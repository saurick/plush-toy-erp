// 通过 Node IPC 绑定启动器寿命；即使启动器被强制结束，Vite 也会收到 disconnect。
if (process.send) {
  const close = () => {
    setTimeout(() => process.exit(1), 5000).unref()
    process.kill(process.pid, 'SIGTERM')
  }
  // 写入器和查看器分离后，通过仅限本机的实例接口报告日志故障。
  delete process.env.ERP_VITE_LOG_FAILED
  process.on('message', (message) => {
    if (message === 'plush:vite-log-failed') process.env.ERP_VITE_LOG_FAILED = '1'
  })
  process.once('disconnect', close)
  process.once('SIGHUP', close)
  if (!process.connected) close()
}
