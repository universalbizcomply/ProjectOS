# Phone sign-in by Tailscale identity (UI-5b)

This note is for the owner and the lead. It says what the `--tailnet-owner` option does, what it protects against, what it does not, and how to run and turn it off. Every name and address below is a placeholder: `<owner-login>` is the email-style login the owner signs in to Tailscale with, `<device-name>.<tailnet>.ts.net` is the phone's page name, and `<port>` is the read-only copy's port. Put the real values only in the owner's own start-up settings, never in a shared file.

## What the option does

The read-only copy of the page (UI-4) already needs the printed password on every request. With `--tailnet-owner`, a request from a device that Tailscale has signed in as the owner can open that read-only page without the password. Three conditions must all hold:

1. The request arrives on the tailnet name, not on the loopback address.
2. It carries exactly one `Tailscale-User-Login` header, set by Tailscale Serve, whose value is the owner login, spelled exactly as given (case and spaces count).
3. The read-only copy is the process that was started with the option.

Any other request goes to the password check exactly as before. A request that signs in this way does not count toward the wrong-password lockout, so the owner's phone is not locked out by someone else's wrong passwords. The option changes nothing else: the note box stays off on the read-only copy, and the ordinary page never reads the header at all.

The printed password still works on every device, and the start-up lines say so.

## What it protects against

- A device that is not signed in to Tailscale as the owner cannot reach the page with this option, because Tailscale Serve sets the header and replaces any copy that a tailnet client sends itself. This was checked on the owner's machine: a forged copy sent by a tailnet client was replaced.
- Someone on the tailnet who is not the owner gets no page without the password.
- The option does not lower the lockout for anyone else. Wrong passwords from other devices still lock the password path for a minute at a time (UI4-RES-1 is answered only for the owner's own devices, see below).

## What it does not protect against

- **Local forgery.** Any program on the owner's computer can connect to the loopback port and send any header it likes, including the identity header. This includes other local accounts on the same machine. This is a known, accepted residual for this read-only page (owner Card 164a). It is recorded as UI5B-R1 in `docs/team/findings-register.md`. Do not treat the identity as proof of a person on this computer.
- **A shared Tailscale account.** Anyone who can use a device signed in as the owner login gets the page without the password. If the owner shares a device or an account, the option lets that person in too.
- **A Serve rule pointed at the ordinary port.** The ordinary page refuses the Tailscale headers, so a Serve rule to it fails for signed-in devices. Do not rely on that. The rule must point only at the read-only copy's port. A forwarding rule on the ordinary page's port is an owner-side mistake (UI4-RES-3), and no code can detect it.
- **Approving from the phone.** Approve-from-phone must not rest on this sign-in. Any action that changes work must keep the password, or a later step that the code checks itself. The identity header is not a second factor.

## Running it

The read-only copy is started with the option added to the existing command. Placeholder values:

```
projectos ui serve --port <port> --tailnet-name <device-name>.<tailnet>.ts.net --tailnet-owner <owner-login>
```

- `--tailnet-owner` is refused unless `--tailnet-name` is given, and the login must contain exactly one `@` with text on both sides. It is at most 254 characters and has no spaces.
- The start-up lines show the login masked (first letter, three stars, then the domain), so a log of the output does not carry the full login.
- The start-at-log-in task is expected to run the same command with the owner's values, inside the owner's own Windows session. This repository does not set that task up. Check the task's action when the computer restarts.
- The password changes every time the command starts, and it is printed once. A device signed in as the owner does not need it.

## Turning it off

Start the read-only copy again without `--tailnet-owner`. The password path then works as in UI-4, and signed-in devices need the password again. To stop the copy altogether, close its window, or end the process, as before. Remove the option from the start-at-log-in task's action as well, or the option comes back at the next start.

## Answered and not answered

- UI4-RES-1 (a device on the private network can lock the read-only copy with wrong passwords) is answered only for the owner's own devices: with the option on, they skip the password path and cannot be locked out. A third party can still lock out password users.
- The phone check that the owner's own device signs in without a password is still owed and must be done by hand, on the owner's phone, after the command is running.
