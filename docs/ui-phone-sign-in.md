# Phone sign-in by Tailscale identity (UI-5b, hardened in UI-5c)

This note is for the owner and the lead. It says what the `--tailnet-owner` option does, what it protects against, what it does not, and how to run and turn it off. Every name and address below is a placeholder: `<owner-login>` is the email-style login the owner signs in to Tailscale with, `<device-name>.<tailnet>.ts.net` is the phone's page name, and `<port>` is the read-only copy's port. Put the real values only in the owner's own start-up settings, never in a shared file.

## What the option does

The read-only copy of the page (UI-4) already needs the printed password on every request. With `--tailnet-owner`, a request from a device that Tailscale has signed in as the owner can open that read-only page without the password. Three conditions must all hold:

1. The request arrives on the tailnet name, not on the loopback address, with exactly one `Host` header.
2. It carries exactly one `Tailscale-User-Login` header, set by Tailscale Serve, whose value is the owner login. Letter case counts, and so does a space inside the value. Spaces and tabs before or after the value do not count: the web server removes them before the page's code sees the value, as it does for every header. The login given at start-up cannot contain a space, so two different logins cannot be confused this way.
3. The read-only copy is the process that was started with the option.

Any other request goes to the password check exactly as before. A request that signs in this way does not count toward the wrong-password lockout, so a phone that reaches the page through the tailnet name is not locked out by someone else's wrong passwords. This holds only for requests that arrive through the tailnet name. A browser on the owner's own computer that opens the read-only copy by its loopback address uses the password, and is locked out with everyone else. The option changes nothing else: the note box stays off on the read-only copy, and the ordinary page never reads the header at all.

One kind of signed-in request is refused (UI-5c). This applies only to a request that signs in by the owner identity as above, and it goes only by three headers on the request (`Sec-Fetch-Site`, `Sec-Fetch-Mode`, `Sec-Fetch-Dest`). When those headers say that another site made the request, and that it is not a top-level opening of the page, the answer is 403 and nothing is built. A request without `Sec-Fetch-Site` is answered as before. A request that signs in with the password instead is not judged by this rule at all. A link to the page followed from another site or app still opens it. The page's own fonts and its timed refresh are not affected. Every response the page's own code writes on the read-only copy also tells the browser not to hand it to another site as a resource (`Cross-Origin-Resource-Policy: same-origin`). A reply the web server writes by itself, before the page's code sees the request (a request it cannot parse, headers that are too large, a request that timed out), does not carry that header.

The printed password still works on every device, and the start-up lines say so. One exception follows from the rule above: a request that is refused on the identity path stays refused even if it also carries the right password.

## What it protects against

- A device that is not signed in to Tailscale as the owner cannot reach the page with this option, because Tailscale Serve sets the header and replaces any copy that a tailnet client sends itself. This was checked on the owner's machine: a forged copy sent by a tailnet client was replaced.
- Someone on the tailnet who is not the owner gets no page without the password.
- The option does not lower the lockout for anyone else. Wrong passwords from other devices still lock the password path for a minute at a time (UI4-RES-1 is answered only for signed-in requests through the tailnet name, see below).
- A background request that a website the owner visits makes to this page from the owner's signed-in device is refused, when the browser marks it with the headers named above. Before UI-5c such a request was answered with the page, which the other site still could not read or change. The limits: the refusal is on the identity path only; it goes by headers, so a browser that does not send them is answered as before UI-5c; the page's code does not tell a browser from any other program, and a program that chooses its own headers is not stopped by it. Separately, the `Cross-Origin-Resource-Policy` header asks a browser not to hand the response to another site as a resource; it does not stop a request from being sent.

## What it does not protect against

- **Local forgery.** Any program on the owner's computer can connect to the loopback port and send any header it likes, including the identity header. This includes other local accounts on the same machine. This is a known, accepted residual for this read-only page (owner Card 164a). It is recorded as UI5B-R1 in `docs/team/findings-register.md`. Do not treat the identity as proof of a person on this computer.
- **A shared Tailscale account.** Anyone who can use a device signed in as the owner login gets the page without the password. If the owner shares a device or an account, the option lets that person in too.
- **A Serve rule pointed at the ordinary port.** The ordinary page refuses the Tailscale headers, so a Serve rule to it fails for signed-in devices. Do not rely on that. The rule must point only at the read-only copy's port. A forwarding rule on the ordinary page's port is an owner-side mistake (UI4-RES-3). The ordinary page refuses a forwarder that marks its requests, as Tailscale Serve does. No code can detect a forwarder that adds no mark, or a rule before any request has arrived.
- **Approving from the phone.** Approve-from-phone must not rest on this sign-in. Any action that changes work must keep the password, or a later step that the code checks itself. The identity header is not a second factor.

## Running it

The read-only copy is started with the option added to the existing command. Placeholder values:

```
projectos ui serve --port <port> --tailnet-name <device-name>.<tailnet>.ts.net --tailnet-owner <owner-login>
```

- `--tailnet-owner` is refused unless `--tailnet-name` is given, and the login must contain exactly one `@` with text on both sides. It is at most 254 characters. It is made of plain visible characters only: no spaces, no commas, no control characters, and no accented or non-English letters.
- Write the login after a space, as shown. The form with an equals sign (`--tailnet-owner=<owner-login>`) is refused, and the refusal does not print it.
- The start-up lines show the login masked (the first character, three stars, then the `@` and the domain), so a log of the output does not carry the full login. A login whose masked form would equal it or contain it whole (one with only one to four stars before the `@`, or one already of the masked shape) is not shown at all: the line says "the owner login (not shown)". A refusal of the `ui serve` options does not print the login either: an option in a form the command does not read, and any stray word on the command line, is counted and not shown.
- The start-at-log-in task is expected to run the same command with the owner's values, inside the owner's own Windows session. This repository does not set that task up. Check the task's action when the computer restarts.
- The password changes every time the command starts, and it is printed once. A device signed in as the owner does not need it.

## Turning it off

Start the read-only copy again without `--tailnet-owner`. The password path then works as in UI-4, and signed-in devices need the password again. To stop the copy altogether, close its window, or end the process, as before. Remove the option from the start-at-log-in task's action as well, or the option comes back at the next start.

## Answered and not answered

- UI4-RES-1 (a device on the private network can lock the read-only copy with wrong passwords) is answered only for requests from the owner's signed-in devices that arrive through the tailnet name: with the option on, they skip the password path and cannot be locked out. A third party can still lock out password users, and that includes the owner's own computer when it opens the read-only copy by its loopback address.
- The phone check that the owner's own device signs in without a password is still owed and must be done by hand, on the owner's phone, after the command is running.
