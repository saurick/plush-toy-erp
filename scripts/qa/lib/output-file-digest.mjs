import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readSync,
  realpathSync,
} from "node:fs";

// 只通过已核对的普通文件描述符分块读。读完再确认文件未被替换或改写。
export function outputFileDigest(
  file,
  info,
  buffer = Buffer.alloc(1024 * 1024),
) {
  if (realpathSync(file) !== file) throw new Error("历史文件路径已变化");
  const fd = openSync(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  const digest = createHash("sha256");
  const verify = () => {
    const current = fstatSync(fd);
    if (
      !current.isFile() ||
      ["dev", "ino", "size", "ctimeMs"].some((k) => current[k] !== info[k])
    )
      throw new Error("统计期间文件已变化，请重新复核");
  };
  try {
    verify();
    let length;
    while ((length = readSync(fd, buffer, 0, buffer.length, null)) > 0)
      digest.update(buffer.subarray(0, length));
    verify();
  } finally {
    closeSync(fd);
  }
  return digest.digest("hex");
}
