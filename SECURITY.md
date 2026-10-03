# Security Policy

## Scope

This project is a read-only client. It performs no authentication and stores no
credentials. The only state it writes is a cache of public page data under
`~/.bolha/cache`, containing nothing secret.

## What counts as a vulnerability

- Anything that would let one user read another's data.
- Anything that writes to bolha.com on the user's behalf without their explicit
  action.
- Any hardcoded credential, token or cookie.
- A path where the client writes outside its cache directory
  (`~/.bolha/cache` by default).
- Unbounded resource use — a crafted input that makes the client request
  unbounded numbers of pages or listings.

## What does not

- Bolha changing its markup or URLs. That is an ordinary maintenance issue; run
  `npm run doctor` and open a bug.
- Being blocked or rate-limited by bolha.com. This client does not attempt to
  work around blocks, and we will not accept patches that try to.
- Missing write operations. They are deliberately out of scope.

## Reporting

Please report security issues privately through the repository's private
reporting channel rather than opening a public issue. Include a description, the
version or commit, and reproduction steps if you have them.

You can expect an acknowledgement within a few days. Please do not disclose the
issue publicly until it has been addressed.

## Responsible use

This is a user-operated tool. It runs on your machine, at human pace, against a
third-party site. Please keep it that way: do not republish scraped content at
scale, do not train models on it, and respect
[bolha.com's terms and robots policy](https://www.bolha.com/robots.txt).