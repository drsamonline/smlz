# Security Policy

## Supported versions

The current release and the `main` branch are supported. Older tags are not maintained, and fixes are not backported to them.

## Reporting a vulnerability

**Please do not open a public issue.**

Report privately to sohilmomin2000@gmail.com, or use GitHub's private security advisory on this repository (*Security → Report a vulnerability*). A private advisory is preferred: it keeps the report, the fix and the release in one place.

Please include:

- what the issue is, and which version or commit it affects;
- the steps to reproduce, or a proof of concept;
- the impact you believe it has;
- any suggested fix.

## What to expect

| Stage | Target |
| --- | --- |
| Acknowledgement | within 48 hours |
| Initial assessment | within 7 days |
| Fix for a critical issue | within 30 days |
| Public disclosure | coordinated with you, after a fix ships |

This is a single-maintainer project, so these are targets rather than a contract. If a report goes unanswered for a week, send a reminder to the same address.

## Scope

In scope: the code in this repository, as distributed.

Out of scope: third-party dependencies (report those upstream), the hosting provider, social engineering, physical access, and denial of service by traffic volume.

Testing must not access, modify or retain another person's data. If you encounter personal data while testing, stop and tell me.

## What this app handles, and how

SMLZ parses files it did not write, which is where its risk lives. Three defences
are deliberate and are tested:

- **Path containment.** An entry named `../../etc/passwd` is written as `etc/passwd`; drive prefixes and control characters are stripped. Unpacked output cannot land outside the folder it is saved into.
- **Size ceilings.** 100 MB per file, 300 MB per selection, 250 MB unpacked, so a crafted archive cannot exhaust a tab's memory.
- **Integrity.** Each ZIP entry's CRC-32 is checked as it is read; a mismatch aborts that entry rather than producing a plausible-looking file.

There is no server, no account and no network request, so there is no remote surface to attack.

## Safe harbour

I will not pursue legal action against a researcher who reports in good faith, within this scope, and without privacy harm or service disruption.

## Credit

With your permission I credit reporters in the release notes.
