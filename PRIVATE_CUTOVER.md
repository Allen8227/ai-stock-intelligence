# V1.9 Private — controlled cutover
This branch is staged only. It is NOT private while the repository/Pages remain public, and not a deployed login service. Do not merge until Cloudflare Access owner login works. No credentials or personal emails belong in Git.
1. In Cloudflare Zero Trust choose Free (check billing). Integrations > Identity providers > add One-time PIN.
2. Create an Allow policy with Include > Emails > owner's exact email. Never include Everyone, all valid emails, or a public email domain. Recommended 24h session. Choose OTP as allowed login method.
3. Workers & Pages > ai-stock-intelligence > Access > Protect this Worker; choose production AND preview traffic, select the policy. Do not protect unrelated Workers. Worker-level Access is required by staged runtime.
4. Test in fresh private browser: unauthenticated root, JSON and JS require authentication; unauthorized email cannot enter; owner can sign in and view all dashboard pages. Revoke sessions when removing a member.
5. Review private GitHub Actions allowance and set a metered Actions budget with stop usage enabled. Ensure Cloudflare Git integration retains access to private repo.
6. Merge only after owner login works; resolve data update conflicts without replacing market JSON/state. Both workflows stop Pages publication. Old Supabase runtime retired. Nine schedules and existing selection/E account preserved.
7. After outstanding public Pages workflows finish or are canceled, unpublish Pages in GitHub Settings > Pages; then Settings > General > Danger Zone > Change visibility > Private. Owner must perform admin-only changes.
8. Verify unauthenticated access to old Pages, raw repo files and all Worker URLs fails; verify approved login, data, stock search, logout and next scheduled update. Old public copies/forks cannot be recalled. Roll back code only while keeping Access policy in place. No new billing tier or domain required for design.
