import Darwin
import Foundation
import Security

private let service = "plush-erp-mcp.openai-tunnel"
private let account = "plush-erp"
private let home = FileManager.default.homeDirectoryForCurrentUser
private let runtime = home.appendingPathComponent(".local/state/plush-erp-mcp/runtime")
private let keyReference = "file:/dev/fd/0"

private struct KeychainFailure: Error {
    let operation: String
    let status: OSStatus
}

private enum LauncherFailure: String, Error {
    case invalidKey = "Expected the existing project runtime key on standard input."
    case keyMismatch = "The login Keychain already contains a different key for this tunnel."
    case invalidProfile = "The tunnel profile does not match the local OpenAI tunnel binding."
    case pipeFailed = "Could not pass the runtime key through the startup pipe."
    case execFailed = "Could not execute the existing tunnel-client."
    case usage = "Usage: tunnel-keychain store-key | check-key | run"
}

private struct TunnelBinding: Decodable {
    let tunnel_id: String
}

private struct TunnelProfile: Decodable {
    struct ControlPlane: Decodable {
        let tunnel_id: String
        let base_url: String
        let api_key: String
    }

    let control_plane: ControlPlane
}

private func check(_ status: OSStatus, _ operation: String) throws {
    if status != errSecSuccess {
        throw KeychainFailure(operation: operation, status: status)
    }
}

private func loginKeychain() throws -> SecKeychain {
    // The file-based login Keychain grants this executable access to its own item.
    try check(SecKeychainSetUserInteractionAllowed(false), "configure noninteractive Keychain access")
    let path = home.appendingPathComponent("Library/Keychains/login.keychain-db").path
    var keychain: SecKeychain?
    try check(SecKeychainOpen(path, &keychain), "open the login Keychain")
    guard let keychain else {
        throw KeychainFailure(operation: "open the login Keychain", status: errSecNoSuchKeychain)
    }
    return keychain
}

private func validatedKey(_ data: Data) throws -> Data {
    guard let value = String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines),
          value.range(of: #"\Ask-proj-[a-zA-Z0-9_-]{24,512}\z"#, options: .regularExpression) != nil else {
        throw LauncherFailure.invalidKey
    }
    return Data(value.utf8)
}

private func readKey(_ keychain: SecKeychain) throws -> Data {
    var length: UInt32 = 0
    var content: UnsafeMutableRawPointer?
    try check(SecKeychainFindGenericPassword(keychain, UInt32(service.utf8.count), service,
                                            UInt32(account.utf8.count), account, &length, &content, nil),
              "read the tunnel key")
    guard let content else { throw LauncherFailure.invalidKey }
    defer { SecKeychainItemFreeContent(nil, content) }
    return try validatedKey(Data(bytes: content, count: Int(length)))
}

private func storeKey(_ keychain: SecKeychain) throws {
    guard isatty(STDIN_FILENO) == 0 else { throw LauncherFailure.invalidKey }
    let input = try FileHandle.standardInput.readToEnd() ?? Data()
    let key = try validatedKey(input)
    do {
        guard try readKey(keychain) == key else { throw LauncherFailure.keyMismatch }
        return
    } catch let error as KeychainFailure where error.status == errSecItemNotFound {
        let status = try key.withUnsafeBytes { bytes in
            guard let address = bytes.baseAddress else { throw LauncherFailure.invalidKey }
            return SecKeychainAddGenericPassword(keychain, UInt32(service.utf8.count), service,
                                                UInt32(account.utf8.count), account,
                                                UInt32(bytes.count), address, nil)
        }
        if status != errSecDuplicateItem {
            try check(status, "store the tunnel key")
        }
    }
    guard try readKey(keychain) == key else { throw LauncherFailure.keyMismatch }
}

private func runTunnel(_ keychain: SecKeychain) throws {
    let binary = runtime.appendingPathComponent("tunnel-client").path
    let profile = runtime.appendingPathComponent("profiles/plush-erp.yaml")
    let binding = runtime.appendingPathComponent("existing-tunnel.json")
    let decoder = JSONDecoder()
    guard let current = try? decoder.decode(TunnelProfile.self, from: Data(contentsOf: profile)),
          let existing = try? decoder.decode(TunnelBinding.self, from: Data(contentsOf: binding)),
          existing.tunnel_id.range(of: #"\Atunnel_[a-f0-9]{32}\z"#, options: .regularExpression) != nil,
          current.control_plane.tunnel_id == existing.tunnel_id,
          current.control_plane.base_url == "https://api.openai.com",
          current.control_plane.api_key == keyReference else {
        throw LauncherFailure.invalidProfile
    }
    let key = try readKey(keychain)

    // Keep the key out of the process environment, arguments and configuration.
    var descriptors = [Int32](repeating: 0, count: 2)
    guard pipe(&descriptors) == 0 else { throw LauncherFailure.pipeFailed }
    let readEnd = descriptors[0]
    let writeEnd = descriptors[1]
    let written = key.withUnsafeBytes { write(writeEnd, $0.baseAddress, $0.count) }
    close(writeEnd)
    guard written == key.count, dup2(readEnd, STDIN_FILENO) != -1 else {
        close(readEnd)
        throw LauncherFailure.pipeFailed
    }
    if readEnd != STDIN_FILENO { close(readEnd) }

    // Use the bound profile and Keychain credential in every login environment.
    for name in ["TUNNEL_CLIENT_CONFIG", "CONTROL_PLANE_API_KEY", "OPENAI_API_KEY",
                 "CONTROL_PLANE_BASE_URL", "CONTROL_PLANE_RESIDENCY", "CONTROL_PLANE_TUNNEL_ID",
                 "CONTROL_PLANE_URL_PATH", "OPENAI_ADMIN_KEY"] {
        unsetenv(name)
    }

    // exec preserves launchd's ownership of the foreground tunnel process.
    let profilePath: String = profile.path
    let command = [binary, "run", "--profile-file", profilePath]
    var arguments = command.map { argument in argument.withCString { strdup($0) } }
    arguments.append(nil)
    defer { arguments.forEach { free($0) } }
    execv(binary, &arguments)
    throw LauncherFailure.execFailed
}

do {
    let keychain = try loginKeychain()
    switch Array(CommandLine.arguments.dropFirst()) {
    case ["store-key"]:
        try storeKey(keychain)
        print("Tunnel key verified in the login Keychain.")
    case ["check-key"]:
        _ = try readKey(keychain)
        print("Tunnel key is readable from the login Keychain.")
    case ["run"]:
        try runTunnel(keychain)
    default:
        throw LauncherFailure.usage
    }
} catch let error as KeychainFailure {
    fputs("plush-erp-mcp: \(error.operation) failed (OSStatus \(error.status)).\n", stderr)
    exit(error.status == errSecItemNotFound ? EX_NOINPUT : EX_NOPERM)
} catch let error as LauncherFailure {
    fputs("plush-erp-mcp: \(error.rawValue)\n", stderr)
    exit(EX_CONFIG)
} catch {
    fputs("plush-erp-mcp: Could not complete the tunnel startup operation.\n", stderr)
    exit(EX_SOFTWARE)
}
