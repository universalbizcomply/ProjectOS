/**
 * The platform-stop state, as the PAGE reads it (UI-1 item F, invariant 5). `readPlatformStop` is not changed for any
 * other caller; this wraps it. Every read of the stop record goes through a containment check first:
 *
 *   * the state folder is a real folder (a link or a junction is not), and the record is ONE regular file with one
 *     name (a hard link to a file elsewhere is not), and it is not larger than `MAX_STOP_BYTES`;
 *   * any other answer is UNKNOWN, which the page presents as STOPPED (`unreadable`), never as "not engaged";
 *   * a state folder or record that is not there at all is "absent", as `readPlatformStop` answers for a missing record.
 *
 * It reads nothing else and writes nothing.
 */
import { platformStopPath, readPlatformStop, type PlatformStopRead } from '../loop/platformStop.js';
import type { System } from '../system.js';
import { folderState } from './narrow.js';

/** A stop record is a few lines. A file this large is not one the page will read. */
export const MAX_STOP_BYTES = 4 * 1024 * 1024;

export function readStopContained(sys: System, stateDir: string | null): PlatformStopRead {
  if (stateDir === null || stateDir.trim() === '') return { kind: 'unresolvable' };
  const path = platformStopPath(stateDir);
  if (sys.statWithin === undefined) return { kind: 'unreadable', path, why: 'the stop record cannot be checked on this system' };
  const folder = folderState(sys, stateDir);
  if (folder.kind === 'nothing') return { kind: 'absent', path };
  if (folder.kind !== 'dir') return { kind: 'unreadable', path, why: 'the state folder is a link, a junction or not a folder' };
  let entry;
  try {
    entry = sys.statWithin(stateDir, path);
  } catch {
    return { kind: 'unreadable', path, why: 'it could not be checked' };
  }
  if (entry.kind === 'nothing') return { kind: 'absent', path };
  if (entry.kind !== 'file') return { kind: 'unreadable', path, why: 'it is a link, a junction or not a regular file' };
  if (entry.links !== 1) return { kind: 'unreadable', path, why: 'it has another name (a hard link), so it may be a file elsewhere' };
  if (entry.size > MAX_STOP_BYTES) return { kind: 'unreadable', path, why: 'it is larger than the page reads' };
  return readPlatformStop(sys, stateDir);
}
