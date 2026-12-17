# Registry: APK library and review in one page

Status: resolved
Type: task
Blocked by: 02

Spec: ../spec.md (Information architecture; user stories 7).

Rename the APK library to **Registry** at `/registry` and merge the APK review page into it.

- **Visibility.** Shown with `apks:browse`, `apks:review` or admin.
- **Review.** Reviewers get the review queue as `?view=review`, plus the block, ban and delete actions inline on each package, shown by permission.
- **Redirects.** `/apks` and `/admin/apk-review` redirect.
- **Administration for reviewers.** A user with only `apks:review` reaches Administration at `/registry?view=review`, as today's apk-review link does.
- **Layout.** Leave room for later sections (OS images, templates) as tabs. Add none now.

Done when: component tests show the review actions only with their permissions; the redirects are tested; and the e2e for the APK library and APK review pass at the new route.

## Answer

- `/registry` replaces `/apks` and `/admin/apk-review` (both, and `/platform/apks`, now redirect permanently; `/apks`/`/admin/apk-review` live in `legacy-redirects.cjs`, query strings kept, tested in unit and e2e). The nav Registry item points at `/registry`.
- One route, two views: the existing APK library (default) and the review queue (`?view=review`). A small segmented control (APK library / Review) shows only to users who can open both; a library-only user never sees review, and an `apks:review`-only user lands on review with no switcher. Block, unblock and delete stay in the review inspector and bulk bar, shown by `apks:block`/`apks:delete`. The control is the place later tabs (OS images, templates) go; none added.
- Registry nav shows for admin, `applications:create`/`update-apk` or `apks:review`. Review-only users get Administration -> `/registry?view=review` (new `administration` flag on nav items, since the link no longer starts with `/admin`). The admin Security group no longer lists APK review (Registry covers it).
- Page title is "Registry" in both views; the "Administration" breadcrumb on review is gone. `docs/user-guide.md` Registry wording updated.
- Verified in the browser (own dev server, throwaway DB, orchestrator read-only): admin light/dark/OLED/phone, review-only user. The orchestrator had no APKs, so only empty states were seen; screenshots `t03-*` in the shots folder.
