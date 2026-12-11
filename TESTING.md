# Manual Verification Checklist

Use this checklist to confirm that a contribution was submitted from a fork and that the contributor has no write access to the upstream repository.

## Fork

- [ ] The pull request head repository is a fork of this repository, not this repository itself.
- [ ] The fork is owned by the contributor's personal account.
- [ ] The head branch exists only in the fork and was not pushed to this repository.

## Base branch

- [ ] The pull request targets `main`.
- [ ] The merge base matches the expected commit on `main`.
- [ ] The diff contains only the intended files and no unrelated changes.

## PR author

- [ ] The pull request was opened by the expected contributor account.
- [ ] The account is not listed as a collaborator or member with write access.

## Commit author

- [ ] Each commit's author name and email match the expected contributor.
- [ ] The committer matches the author, or any difference is expected and explained.
- [ ] If commits are signed, the signature shows as verified for the expected account.

## No upstream write access

- [ ] The contributor's permission level on this repository is read or none.
- [ ] No branches, tags, or releases were created in this repository by the contributor.
- [ ] Repository settings, existing pull requests, and protected branches are unchanged.
