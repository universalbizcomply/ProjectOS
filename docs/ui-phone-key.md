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
2. In a terminal window on the computer, run the set-up. It refuses to start if it is not in a terminal window, if there is already a file at the path, if the folder for the file is missing, or if the port is in use.

   ```
   projectos ui enrol-phone --port <port> --tailnet-name <device-name>.<tailnet>.ts.net --tailnet-owner <owner-login> --phone-key-file <key-file>
   ```

3. On the phone, open the address of the read-only page with `/phone/enrol` on the end. Tap **Set up now** and let the phone make the key. Then tap **Confirm the new key**, so the phone shows that it holds the key.
4. The phone shows a number of sixteen digits in four groups. Type that number at the computer. The computer never shows it, so the number typed can only have been read from the phone.
5. If the number matches, the candidate record is written and the command ends. If it does not match in three tries, or ten minutes pass, or anything else fails, nothing is written. In that case delete the unused key on the phone (Settings, Passwords) and start again.
6. Start the read-only copy again, with the option added:

   ```
   projectos ui serve --port <port> --tailnet-name <device-name>.<tailnet>.ts.net --tailnet-owner <owner-login> --phone-key-file <key-file>
   ```

The set-up command serves only the set-up page, for at most ten minutes and for one set-up. The set-up page is never served by `ui serve`. The record is written once and never replaced: to set up again, use a new file path or remove the old file yourself.

## Checking it

On the phone copy there is one new link, **Check my phone key**. Tap it, then tap **Check now**. The page says one of two things:

- "The key verified. Nothing was decided." It then lists what the phone reported: whether the phone verified you, whether the key can be backed up or synced, whether it is backed up or synced now, and whether the use counter was zero.
- "The key did not verify. Nothing was decided." It names the check that failed in one word.

A check can be run any number of times. It writes nothing on the computer.

## What the computer checks

Each check uses a fresh random challenge, made for the check and for nothing else, used once, and good for two minutes. At most eight wait at a time, and all are lost when the page restarts. The computer then checks, among other things: that the answer was made for this page's exact address and not inside another site; that the phone says a person was present and was verified; that the answer is for the recorded key; and that the signature is the recorded key's signature over that challenge.

A request to the check must come from the page itself. Before reading anything sent, the computer checks the sign-in (the owner's Tailscale identity or the printed password), the address the request was sent to, that it names the page's own address as its source, and that it is the small JSON request the page's script sends.

## Limits

- **The phone passcode also unlocks the key.** Someone who holds the phone and knows its passcode can use the key.
- **The key may sync to the owner's other Apple devices.** A passkey kept in the phone's password store can be copied to the owner's other devices through iCloud. The check page shows what the phone reports about this.
- **A signature shows the key was used, not what was shown (PH-R1).** The phone signs a challenge. It does not sign what was on the screen. So a signature is evidence that the key was used on a page at this address, and not evidence of what that page displayed. This matters for any later slice that would let the key approve something, and it is recorded as an open residual.
- **A candidate has no authority.** Making a key count for anything is a later slice, and needs the owner's own confirmation step.
- **The terminal step is not the anchor.** A program running as the owner on the computer can start the set-up and type into a terminal. The typed number ties the record to the phone in the owner's hand during a set-up the owner runs. It is not a defence against a program already running as the owner on this computer.
- **The sign-in limits are unchanged.** The Tailscale identity can be forged by a program on this computer (UI5B-R1 in `docs/team/findings-register.md`). The check does not rest on it: the check rests on the signature.
- **No attestation is read.** The computer does not learn the make of the phone, or whether the key is held in hardware.
- **The use counter is not stored.** It is remembered only while the page runs.

## Turning it off

Start the read-only copy without `--phone-key-file`. The link and the check are gone. To remove the key altogether, also delete the record file and delete the key on the phone (Settings, Passwords).
