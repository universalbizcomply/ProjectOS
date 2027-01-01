# The phone key and the check that decides nothing (PK-1)

This note is for the owner and the lead. It says what the phone key is in this slice, how to set it up, how to check it, and what it does not show. Every name below is a placeholder: `<owner-login>` is the login the owner signs in to Tailscale with, `<device-name>.<tailnet>.ts.net` is the read-only page's name, `<port>` is the read-only copy's port, and `<key-file>` is the full path of a file outside this repository. Put the real values only in the owner's own start-up settings, never in a shared file.

## What it is

A phone key is a passkey: a key made on the owner's phone, kept by the phone, and used only after Face ID, Touch ID or the phone's passcode. The computer keeps the public half in one small file. There is no secret in that file.

This slice does two things and no more:

1. A short set-up command records a **candidate** key.
2. The read-only phone copy gains a page, "Check my phone key", that asks the phone to sign a fresh challenge and says whether the signature verifies.

**It decides nothing.** A candidate key has no authority. Nothing in this slice can approve, refuse, expire or change a card, and no code in it reaches the decision inbox. The check is there so the owner can see, on the real phone, that the key works and what the phone reports about it.

Both parts are off unless the option `--phone-key-file` is given. Without it the read-only copy is exactly what it was: no script, and every POST refused. The ordinary page on the computer never takes the option.

## Setting it up

1. Stop the read-only copy. The set-up uses the same port, so the Tailscale serve rule already points at it. No Tailscale setting changes.
2. In a terminal window on the computer, run the set-up. It refuses to start if it is not in a terminal window, if there is already a file at the path, if the folder for the file is missing, if the path has a step up a folder (`..`) anywhere in it, if the path leads into this repository (by its spelling, or through a link or a junction), or if the port is in use. After two first looks at the path as it is spelt (is a file there, is the folder there), the set-up works out once where the folder really is, and from then on looks at and writes to that one place.

   ```
   projectos ui enrol-phone --port <port> --tailnet-name <device-name>.<tailnet>.ts.net --tailnet-owner <owner-login> --phone-key-file <key-file>
   ```

3. On the phone, open the address of the read-only page with `/phone/enrol` on the end. Tap **Set up now** and let the phone make the key. Then tap **Confirm the new key**, so the phone shows that it holds the key.
4. The phone shows a number of sixteen digits in four groups. Type that number at the computer and press Enter. The number does not show as you type, and no mark appears for a key: the screen stays as it is until you press Enter. The computer stops showing what is typed before it asks for the number, so wait for the question: keys pressed before it appears are outside this, and some terminals show them. Backspace removes the last key. Ctrl+C cancels the set-up. The set-up command does not print the number. Read it from your own phone before you type it. A matching number shows that what was typed is the fingerprint of the key being set up. It does not show which device made that key: see Limits.
5. If the number matches, the candidate record is written and the command ends. The record appears at its path complete or not at all. If the number does not match in three tries, or the ten minutes have passed by the time the number is checked (even when it is the right number), or the folder now leads anywhere other than where it led at the start, or the typing is cancelled, nothing is written. In that case delete the unused key on the phone (Settings, Passwords) and start again.

   Two cases have words of their own. On a disk that cannot give a file a second name (a hard link), the set-up refuses and writes no record: there is no other way of writing it, so choose a folder on an ordinary disk of the computer. And the record is first written to a temporary file beside it, whose name ends in `.tmp`. If the set-up fails and that temporary file cannot be removed, the command does not say that nothing was saved: it says that no phone key file was saved and that a temporary copy may be left, and that copy can be deleted. It holds no secret.
6. Start the read-only copy again, with the option added:

   ```
   projectos ui serve --port <port> --tailnet-name <device-name>.<tailnet>.ts.net --tailnet-owner <owner-login> --phone-key-file <key-file>
   ```

The set-up command serves only the set-up page, for at most ten minutes and for one set-up. The ten minutes are measured on a clock that a change to the computer's date and time does not move. The set-up page is never served by `ui serve`. The record is written once and never replaced: to set up again, use a new file path or remove the old file yourself.

If two keys are made during one set-up, only the newest can be confirmed: making a key cancels every confirmation that was waiting for an earlier one.

## Checking it

On the phone copy there is one new link, **Check my phone key**. Tap it, then tap **Check now**. The page says one of two things:

- "The key verified. Nothing was decided." It then lists what the phone reported: whether the phone verified you, whether the key can be backed up or synced, whether it is backed up or synced now, and whether the use counter was zero.
- "The key did not verify. Nothing was decided." It names the check that failed in one word.

A check can be run any number of times. It writes nothing on the computer.

## What the computer checks

Each check uses a fresh random challenge, made for the check and for nothing else, used once, and good for two minutes. At most eight wait at a time, and all are lost when the page restarts. The computer then checks, among other things: that the answer was made for this page's exact address and not inside another site; that the signed data says a person was present and was verified; that the answer is for the recorded key; and that the signature is the recorded key's signature over that challenge.

What a passing check shows is this and no more: a client that holds the private key of the recorded key signed this challenge for this address. At set-up, likewise, what is shown is that a client supplied a public key and proved it holds the matching private key.

Some details of what is and is not read:

- **The use counter.** A key that keeps no counter reports zero every time, and that is accepted. Keys that sync usually do this. Once a counter is above zero it must rise at each check. A counter of zero shows nothing about copies of the key.
- **Extension data.** If the phone adds extension data to what it signs, the signature covers it, but the computer does not read what is in it. Data that says it has extensions and carries none is refused.
- **The answer's text.** The computer is stricter than the passkey standard in one place: an answer whose text starts with a byte order mark is refused, where the standard would have it removed and read. No browser is known to send one.
- **The key inside the phone's own data.** At set-up the computer checks the key's id inside the phone's data and its length, and does not read the copy of the key that follows it (PK1-R4).

The request to the check must satisfy a guard before anything sent is read. In order, the computer checks the sign-in (the owner's Tailscale identity or the printed password), the address the request was sent to, that it names the page's own address as its one source, that it does not say it comes from another site, and that it carries exactly one content type, which is JSON. What is sent is then read up to 16 KiB and must be one JSON object. A browser sets these headers itself and a page on another site cannot forge them, so the guard stops other sites' pages. It is a check on what the request says: a program that is not a browser can send the same headers, and for such a program the guard shows nothing. What holds then is the sign-in and the signature.

The phone pages are the only pages with a script. Their policy allows scripts from this same address and nowhere else, and the computer serves exactly one fixed script for each phone page. The main page has no script.

## Limits

- **The phone passcode also unlocks the key.** Someone who holds the phone and knows its passcode can use the key.
- **The key may sync to the owner's other Apple devices.** A passkey kept in the phone's password store can be copied to the owner's other devices through iCloud. The check page shows what the phone reports about this.
- **A signature shows the key was used, not what was shown (PH-R1).** The phone signs a challenge. It does not sign what was on the screen. So a signature is evidence that the key was used on a page at this address, and not evidence of what that page displayed. This matters for any later slice that would let the key approve something, and it is recorded as an open residual.
- **A candidate has no authority.** Making a key count for anything is a later slice, and needs the owner's own confirmation step.
- **The terminal step is not the anchor.** A matching number shows that the number typed is the fingerprint of the candidate key. It does not show which device made the key. When the owner runs the set-up and reads the number from their own phone, that ties the record to that phone. A program running as the owner on the computer can start the set-up, supply a key of its own and type into a terminal, so the step is not a defence against a program already running as the owner on this computer (PK1-R3).
- **The path check is a look, not a lock.** The set-up looks at where the file path really leads when it starts and again immediately before it writes. A program running as the owner could change a folder in the moment between that last look and the write. This is the same residual as the line above.
- **The sign-in limits are unchanged.** The Tailscale identity can be forged by a program on this computer (UI5B-R1 in `docs/team/findings-register.md`). The check does not rest on it: the check rests on the signature.
- **No attestation is read.** The computer does not learn the make of the phone, or whether the key is held in hardware.
- **The use counter is not stored.** It is remembered only while the page runs, and a key that reports zero has no counter to check.

## Turning it off

Start the read-only copy without `--phone-key-file`. The link and the check are gone. To remove the key altogether, also delete the record file and delete the key on the phone (Settings, Passwords).
