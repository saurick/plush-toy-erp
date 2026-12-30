"""Mac-only switch shared by the local console, chat and Codex bridge."""
from datetime import datetime, timezone
import fcntl
import json
import os
from pathlib import Path
import re
import stat
import sys
from uuid import uuid4


JOURNAL = Path(__file__).resolve().with_suffix('.jsonl')


def require(condition):
    if not condition:
        raise ValueError('invalid delegation policy')


def read_state(stream):
    stream.seek(0)
    line = None
    for line in stream:
        pass
    require(line and line.endswith(b'\n'))
    event = json.loads(line)
    require(set(event) == {'enabled', 'revision', 'source', 'at'})
    require(type(event['enabled']) is bool and re.fullmatch('[a-f0-9]{32}', event['revision']))
    require(event['source'] in ('install', 'chat', 'workbench'))
    require(datetime.fromisoformat(event['at']).tzinfo is not None)
    return {key: event[key] for key in ('enabled', 'revision')}


def main(action):
    require(action in ('init-on', 'status', 'apply', 'on', 'off'))
    read = action == 'status'
    flags = os.O_RDONLY if read else os.O_RDWR | os.O_APPEND
    if action == 'init-on':
        flags |= os.O_CREAT | os.O_EXCL
    fd = os.open(JOURNAL, flags | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
    with os.fdopen(fd, 'rb' if read else 'a+b') as stream:
        info = os.fstat(fd)
        require(stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid())
        require(info.st_nlink == 1 and info.st_mode & 0o077 == 0)
        fcntl.flock(fd, (fcntl.LOCK_SH if read else fcntl.LOCK_EX) | fcntl.LOCK_NB)
        current = None if action == 'init-on' else read_state(stream)
        if read:
            return current
        enabled = action in ('on', 'init-on')
        source = 'install' if current is None else 'chat'
        if action == 'apply':
            intent = json.load(sys.stdin)
            require(set(intent) == {'revision', 'enabled'} and type(intent['enabled']) is bool)
            require(re.fullmatch('[a-f0-9]{32}', intent['revision']))
            if current['revision'] != intent['revision']:
                return {'conflict': True}
            enabled, source = intent['enabled'], 'workbench'
        if current and current['enabled'] == enabled:
            return current
        event = dict(enabled=enabled, revision=uuid4().hex, source=source,
                     at=datetime.now(timezone.utc).isoformat())
        stream.write((json.dumps(event) + '\n').encode())
        stream.flush()
        os.fsync(fd)
        saved = read_state(stream)
        require(saved['revision'] == event['revision'] and saved['enabled'] == enabled)
        return saved


if __name__ == '__main__':
    os.umask(0o077)
    try:
        require(len(sys.argv) == 2)
        print(json.dumps(main(sys.argv[1])))
    except BlockingIOError:
        print(json.dumps({'conflict': True}))
    except (ValueError, KeyError, TypeError, OSError):
        sys.exit('Gemini delegation policy unavailable')
