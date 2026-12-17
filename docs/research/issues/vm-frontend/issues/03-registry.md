# Registry: APK library and review in one page

Status: ready-for-agent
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
