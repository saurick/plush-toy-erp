"""Install as ~/.codex/subagents.py on both hosts. No background process."""
import fcntl
from contextlib import contextmanager
from hashlib import sha256
import stat
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from uuid import uuid4


HOME = Path(__file__).resolve().parent
JOURNAL = HOME / 'subagents.jsonl'
BEIJING = timezone(timedelta(hours=8))


def today():
    return datetime.now(BEIJING).date().isoformat()


def check(condition):
    if not condition:
        raise ValueError('invalid policy')


def validate(state):
    check(set(state) == {'mode', 'enabled', 'day', 'revision'})
    check(state['mode'] in ('off', 'on-demand', 'full'))
    check(state['enabled'] is (state['mode'] != 'off'))
    check(re.fullmatch('[a-f0-9]{32}', state['revision']))
    day = state['day']
    if day is not None:
        check(state['mode'] == 'on-demand')
        check(datetime.strptime(day, '%Y-%m-%d').date().isoformat() == day)
    return state


@contextmanager
def journal(lock=None):
    fd = os.open(JOURNAL, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as stream:
        info = os.fstat(fd)
        check(stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid() and info.st_nlink == 1)
        if lock is not None:
            fcntl.flock(fd, lock | fcntl.LOCK_NB)
        yield stream


def current():
    # A missing, damaged or inaccessible policy must not silently enable delegation.
    with journal() as stream:
        last = None
        for last in stream:
            pass
    check(last and last.endswith(b'\n'))
    event = json.loads(last)
    # Boolean-only records predate full mode and can only grant on-demand use.
    if 'mode' not in event:
        check(type(event['enabled']) is bool)
        event['mode'] = 'on-demand' if event['enabled'] else 'off'
    state = validate({key: event[key] for key in ('mode', 'enabled', 'day', 'revision')})
    if state['day'] and state['day'] != today():
        state.update(mode='off', enabled=False, day=None)
    return state


def record(mode, day, source):
    state = validate(dict(mode=mode, enabled=mode != 'off', day=day, revision=uuid4().hex))
    event = dict(state, source=source, at=datetime.now(timezone.utc).isoformat())
    fd = os.open(JOURNAL, os.O_APPEND | os.O_WRONLY | os.O_NOFOLLOW)
    with os.fdopen(fd, 'a') as stream:
        stream.write(json.dumps(event) + '\n')
        stream.flush()
        os.fsync(stream)
    return current()


def update(expected, mode, day, source):
    state = current()
    if state['revision'] != expected or (day and day != today()):
        return None
    if state['mode'] == mode and state['day'] == day:
        return state
    return record(mode, day, source)


def version():
    return sha256(Path(__file__).read_bytes()).hexdigest()


def peer(command=None):
    # Only the preconfigured SSH alias and a fixed remote entry are used.
    try:
        config = json.loads((HOME / 'global-rules-sync/config.json').read_text())
        alias = config['peer']
        check(re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]*', alias))
        envelope = dict(home=config['peer_codex_home'], version=version(), command=command)
        result = subprocess.run(
            ['/usr/bin/ssh', '-oBatchMode=yes', '-oConnectTimeout=3',
             '-oStrictHostKeyChecking=yes', '-oClearAllForwardings=yes', alias,
             'python3 -I ~/.codex/subagents.py replica'],
            input=json.dumps(envelope), capture_output=True, text=True, timeout=6, check=True)
        return validate(json.loads(result.stdout))
    except (OSError, ValueError, TypeError, KeyError, subprocess.SubprocessError):
        return None


def pair(state, remote):
    return dict(local=state, remote=remote)


def sync(request, source):
    # Compare both revisions before a change. Retry copies the confirmed local
    # value only; the peer performs its own compare-and-set under the file lock.
    before = current()
    if before['revision'] != request['local']:
        return {'conflict': True}
    remote = peer()
    if source == 'chat':
        request['remote'] = remote and remote['revision']
    if remote and request['remote'] and remote['revision'] != request['remote']:
        return {'conflict': True}
    if request['action'] == 'retry':
        state = current()
        if state != before:
            return {'conflict': True}
    else:
        state = update(before['revision'], request['mode'], request.get('day'), source)
        if state is None:
            return {'conflict': True}
    if remote and (state['mode'], state['day']) != (remote['mode'], remote['day']):
        if not request['remote'] and request['action'] != 'retry':
            return pair(state, remote)
        remote = peer(dict(expected=remote['revision'], mode=state['mode'], day=state['day']))
    latest = current()
    return pair(latest, remote) if latest == state else {'conflict': True}


def dispatch(action):
    if action == 'replica':
        envelope = json.load(sys.stdin)
        check(envelope['home'] == str(HOME) and envelope['version'] == version())
        payload = envelope['command']
        if payload is None:
            return current()
        return update(payload['expected'], payload['mode'], payload['day'], 'peer') or current()
    if action in ('init-today', 'init-off'):
        with JOURNAL.open('xb'):
            pass
        temporary = action == 'init-today'
        return record('on-demand' if temporary else 'off', today() if temporary else None, 'install')
    if action == 'mode':
        return current()
    if action == 'status':
        # Recheck the effective date after the network round trip.
        remote = peer()
        if remote and remote['day'] and remote['day'] != today():
            remote = None
        return pair(current(), remote)
    if action == 'apply':
        intent = json.load(sys.stdin)
        check(intent['action'] in ('set', 'retry'))
        fields = {'action', 'local', 'remote'}
        if intent['action'] == 'set':
            fields.add('mode')
        check(set(intent) == fields)
        return sync(intent, 'workbench')
    if action in ('on', 'off', 'full', 'today', 'retry'):
        state = current()
        return sync(dict(local=state['revision'], remote=None,
                         action=action, mode='on-demand' if action in ('on', 'today') else action,
                         day=today() if action == 'today' else None), 'chat')
    raise ValueError('unknown action')


def main(action):
    if action.startswith('init-') or action == 'mode':
        return dispatch(action)
    # Keep CLI, browser and peer changes serialized through the final readback.
    try:
        with journal(fcntl.LOCK_SH if action == 'status' else fcntl.LOCK_EX):
            return dispatch(action)
    except BlockingIOError:
        return {'conflict': True}


if __name__ == '__main__':
    os.umask(0o077)
    try:
        check(len(sys.argv) == 2)
        print(json.dumps(main(sys.argv[1])))
    except (ValueError, OSError, KeyError, TypeError):
        sys.exit('Codex subagent policy unavailable')
