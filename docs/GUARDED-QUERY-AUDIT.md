# Guarded query inventory

Complete native-driver and tenant aggregation call-site list. Global auth, session, user, and lookup-route queries have no tenant predicate by design; they resolve identity or a candidate tenant and do not grant tenant access. Tenant-owned calls use `tenantQuery()` except organization lookup by its own `_id`. Membership, invitation, and transfer rows have no `deletedAt`; role and organization rows do.

| File:line                                              | Function                    | Operation                       | Reason                                                    |
| ------------------------------------------------------ | --------------------------- | ------------------------------- | --------------------------------------------------------- |
| `apps/api/src/middleware/auth-session.ts:36`           | `module`                    | `Session.updateOne`             | Global credential, token or session lookup / atomic state |
| `apps/api/src/middleware/auth-session.ts:49`           | `module`                    | `Session.updateOne`             | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/controller.ts:115`          | `sessions`                  | `Session.find`                  | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/service.ts:56`              | `findUserByEmail`           | `User.findOne`                  | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/service.ts:70`              | `findToken`                 | `AuthToken.findOne`             | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/service.ts:87`              | `findRefresh`               | `RefreshToken.findOne`          | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/service.ts:175`             | `issueEmailToken`           | `AuthToken.updateMany`          | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/service.ts:278`             | `verifyEmail`               | `AuthToken.updateOne`           | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/service.ts:289`             | `verifyEmail`               | `User.updateOne`                | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/service.ts:391`             | `login`                     | `User.updateOne`                | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/service.ts:431`             | `refresh`                   | `Session.updateMany`            | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/service.ts:436`             | `refresh`                   | `RefreshToken.updateMany`       | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/service.ts:469`             | `refresh`                   | `Session.updateOne`             | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/service.ts:483`             | `refresh`                   | `RefreshToken.updateOne`        | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/service.ts:505`             | `refresh`                   | `RefreshToken.updateOne`        | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/service.ts:510`             | `refresh`                   | `Session.updateOne`             | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/service.ts:548`             | `revokeSession`             | `Session.findOne`               | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/service.ts:556`             | `revokeSession`             | `Session.updateOne`             | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/service.ts:561`             | `revokeSession`             | `RefreshToken.updateMany`       | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:80`              | `notify`                    | `AuthNotification.updateOne`    | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:105`             | `revokeSessions`            | `Session.find`                  | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:108`             | `revokeSessions`            | `Session.updateMany`            | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:115`             | `revokeSessions`            | `RefreshToken.updateMany`       | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:128`             | `forgotPassword`            | `AuthToken.updateMany`          | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:183`             | `resetPassword`             | `AuthToken.updateOne`           | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:193`             | `resetPassword`             | `AuthToken.updateMany`          | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:202`             | `resetPassword`             | `User.updateOne`                | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:210`             | `resetPassword`             | `Session.updateMany`            | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:215`             | `resetPassword`             | `RefreshToken.updateMany`       | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:260`             | `changePassword`            | `Session.find`                  | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:267`             | `changePassword`            | `User.updateOne`                | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:274`             | `changePassword`            | `Session.updateMany`            | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:283`             | `changePassword`            | `RefreshToken.updateMany`       | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:292`             | `changePassword`            | `AuthToken.updateMany`          | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:341`             | `setup`                     | `User.updateOne`                | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:376`             | `confirm`                   | `User.findOneAndUpdate`         | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:408`             | `confirm`                   | `User.updateOne`                | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:466`             | `consumeFactor`             | `User.updateOne`                | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:479`             | `consumeFactor`             | `User.updateOne`                | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:504`             | `challenge`                 | `AuthToken.findOneAndUpdate`    | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:539`             | `challenge`                 | `AuthToken.updateOne`           | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:565`             | `challenge`                 | `AuthToken.updateOne`           | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:623`             | `disable`                   | `User.updateOne`                | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/auth/phase3b.ts:677`             | `regenerate`                | `User.updateOne`                | Global credential, token or session lookup / atomic state |
| `apps/api/src/modules/tenant/repository.ts:20`         | `activeMembershipsForUser`  | `Membership.find`               | Pre-tenant membership list and cursor                     |
| `apps/api/src/modules/tenant/repository.ts:53`         | `createOrganizationRecords` | `User.updateOne`                | Global identity, session or pre-tenant route state        |
| `apps/api/src/modules/tenant/repository.ts:138`        | `listMyOrganizations`       | `Membership.find`               | Pre-tenant membership list and cursor                     |
| `apps/api/src/modules/tenant/repository.ts:146`        | `listMyOrganizations`       | `Organization.find`             | Pre-tenant membership list and cursor                     |
| `apps/api/src/modules/tenant/repository.ts:161`        | `getOrganization`           | `Organization.findOne`          | Organization-by-ID lookup or atomic owner update          |
| `apps/api/src/modules/tenant/repository.ts:181`        | `updateOrganization`        | `Organization.findOneAndUpdate` | Organization-by-ID lookup or atomic owner update          |
| `apps/api/src/modules/tenant/repository.ts:211`        | `switchActiveOrganization`  | `Membership.findOne`            | Tenant membership lookup or atomic state change           |
| `apps/api/src/modules/tenant/repository.ts:215`        | `switchActiveOrganization`  | `Session.updateOne`             | Global identity, session or pre-tenant route state        |
| `apps/api/src/modules/tenant/repository.ts:222`        | `switchActiveOrganization`  | `User.updateOne`                | Global identity, session or pre-tenant route state        |
| `apps/api/src/modules/tenant/repository.ts:425`        | `tenantRepository`          | `model.findOne`                 | Shared tenant, live-row and scope boundary                |
| `apps/api/src/modules/tenant/repository.ts:436`        | `tenantRepository`          | `model.find`                    | Shared tenant, live-row and scope boundary                |
| `apps/api/src/modules/tenant/repository.ts:452`        | `tenantRepository`          | `model.updateOne`               | Shared tenant, live-row and scope boundary                |
| `apps/api/src/modules/tenant/repository.ts:464`        | `tenantRepository`          | `model.updateOne`               | Shared tenant, live-row and scope boundary                |
| `apps/api/src/modules/tenant/repository.ts:533`        | `tenantAggregate`           | `model.aggregate`               | Organization-first aggregation with constrained lookups   |
| `apps/api/src/modules/tenant/people-repository.ts:85`  | `listMembers`               | `Membership.find`               | Tenant membership lookup or atomic state change           |
| `apps/api/src/modules/tenant/people-repository.ts:96`  | `listMembers`               | `User.find`                     | Global identity, session or pre-tenant route state        |
| `apps/api/src/modules/tenant/people-repository.ts:99`  | `listMembers`               | `Role.find`                     | Tenant role lookup or authority check                     |
| `apps/api/src/modules/tenant/people-repository.ts:115` | `memberById`                | `Membership.findOne`            | Tenant membership lookup or atomic state change           |
| `apps/api/src/modules/tenant/people-repository.ts:121` | `memberById`                | `Role.findOne`                  | Tenant role lookup or authority check                     |
| `apps/api/src/modules/tenant/people-repository.ts:132` | `memberByUser`              | `Membership.findOne`            | Tenant membership lookup or atomic state change           |
| `apps/api/src/modules/tenant/people-repository.ts:136` | `memberByUser`              | `Role.findOne`                  | Tenant role lookup or authority check                     |
| `apps/api/src/modules/tenant/people-repository.ts:143` | `getOrganizationForPeople`  | `Organization.findOne`          | Organization-by-ID lookup or atomic owner update          |
| `apps/api/src/modules/tenant/people-repository.ts:152` | `getPeopleRole`             | `Role.findOne`                  | Tenant role lookup or authority check                     |
| `apps/api/src/modules/tenant/people-repository.ts:162` | `listInvitations`           | `Invitation.find`               | Tenant invitation expiry, token or state check            |
| `apps/api/src/modules/tenant/people-repository.ts:179` | `invitationById`            | `Invitation.findOne`            | Tenant invitation expiry, token or state check            |
| `apps/api/src/modules/tenant/people-repository.ts:202` | `createInvitation`          | `Invitation.findOne`            | Tenant invitation expiry, token or state check            |
| `apps/api/src/modules/tenant/people-repository.ts:211` | `createInvitation`          | `Invitation.updateOne`          | Tenant invitation expiry, token or state check            |
| `apps/api/src/modules/tenant/people-repository.ts:221` | `createInvitation`          | `LookupRoute.updateOne`         | Global identity, session or pre-tenant route state        |
| `apps/api/src/modules/tenant/people-repository.ts:290` | `changeInvitationState`     | `Invitation.findOneAndUpdate`   | Tenant invitation expiry, token or state check            |
| `apps/api/src/modules/tenant/people-repository.ts:301` | `changeInvitationState`     | `LookupRoute.updateOne`         | Global identity, session or pre-tenant route state        |
| `apps/api/src/modules/tenant/people-repository.ts:330` | `resendInvitation`          | `Invitation.findOne`            | Tenant invitation expiry, token or state check            |
| `apps/api/src/modules/tenant/people-repository.ts:352` | `resendInvitation`          | `LookupRoute.updateOne`         | Global identity, session or pre-tenant route state        |
| `apps/api/src/modules/tenant/people-repository.ts:383` | `routeInvitation`           | `LookupRoute.findOne`           | Global identity, session or pre-tenant route state        |
| `apps/api/src/modules/tenant/people-repository.ts:389` | `routeInvitation`           | `Invitation.findOne`            | Tenant invitation expiry, token or state check            |
| `apps/api/src/modules/tenant/people-repository.ts:415` | `acceptInvitation`          | `Invitation.findOne`            | Tenant invitation expiry, token or state check            |
| `apps/api/src/modules/tenant/people-repository.ts:436` | `acceptInvitation`          | `Role.findOne`                  | Tenant role lookup or authority check                     |
| `apps/api/src/modules/tenant/people-repository.ts:480` | `acceptInvitation`          | `Membership.updateOne`          | Tenant membership lookup or atomic state change           |
| `apps/api/src/modules/tenant/people-repository.ts:495` | `acceptInvitation`          | `Membership.findOne`            | Tenant membership lookup or atomic state change           |
| `apps/api/src/modules/tenant/people-repository.ts:499` | `acceptInvitation`          | `Invitation.updateOne`          | Tenant invitation expiry, token or state check            |
| `apps/api/src/modules/tenant/people-repository.ts:523` | `acceptInvitation`          | `LookupRoute.updateOne`         | Global identity, session or pre-tenant route state        |
| `apps/api/src/modules/tenant/people-repository.ts:532` | `acceptInvitation`          | `Session.updateOne`             | Global identity, session or pre-tenant route state        |
| `apps/api/src/modules/tenant/people-repository.ts:562` | `setMemberState`            | `Membership.findOne`            | Tenant membership lookup or atomic state change           |
| `apps/api/src/modules/tenant/people-repository.ts:569` | `setMemberState`            | `Membership.updateOne`          | Tenant membership lookup or atomic state change           |
| `apps/api/src/modules/tenant/people-repository.ts:581` | `setMemberState`            | `Session.updateMany`            | Global identity, session or pre-tenant route state        |
| `apps/api/src/modules/tenant/people-repository.ts:619` | `changeMemberRole`          | `Membership.findOne`            | Tenant membership lookup or atomic state change           |
| `apps/api/src/modules/tenant/people-repository.ts:622` | `changeMemberRole`          | `Role.findOne`                  | Tenant role lookup or authority check                     |
| `apps/api/src/modules/tenant/people-repository.ts:632` | `changeMemberRole`          | `Membership.updateOne`          | Tenant membership lookup or atomic state change           |
| `apps/api/src/modules/tenant/people-repository.ts:671` | `leaveOrganization`         | `Membership.findOne`            | Tenant membership lookup or atomic state change           |
| `apps/api/src/modules/tenant/people-repository.ts:676` | `leaveOrganization`         | `Membership.updateOne`          | Tenant membership lookup or atomic state change           |
| `apps/api/src/modules/tenant/people-repository.ts:687` | `leaveOrganization`         | `Session.updateMany`            | Global identity, session or pre-tenant route state        |
| `apps/api/src/modules/tenant/people-repository.ts:711` | `createTransfer`            | `OwnershipTransfer.find`        | Tenant transfer expiry or state check                     |
| `apps/api/src/modules/tenant/people-repository.ts:720` | `createTransfer`            | `OwnershipTransfer.updateOne`   | Tenant transfer expiry or state check                     |
| `apps/api/src/modules/tenant/people-repository.ts:770` | `transferById`              | `OwnershipTransfer.findOne`     | Tenant transfer expiry or state check                     |
| `apps/api/src/modules/tenant/people-repository.ts:785` | `finishTransfer`            | `OwnershipTransfer.findOne`     | Tenant transfer expiry or state check                     |
| `apps/api/src/modules/tenant/people-repository.ts:804` | `finishTransfer`            | `Membership.findOne`            | Tenant membership lookup or atomic state change           |
| `apps/api/src/modules/tenant/people-repository.ts:812` | `finishTransfer`            | `Membership.findOne`            | Tenant membership lookup or atomic state change           |
| `apps/api/src/modules/tenant/people-repository.ts:820` | `finishTransfer`            | `Role.findOne`                  | Tenant role lookup or authority check                     |
| `apps/api/src/modules/tenant/people-repository.ts:823` | `finishTransfer`            | `Role.findOne`                  | Tenant role lookup or authority check                     |
| `apps/api/src/modules/tenant/people-repository.ts:838` | `finishTransfer`            | `Membership.updateOne`          | Tenant membership lookup or atomic state change           |
| `apps/api/src/modules/tenant/people-repository.ts:849` | `finishTransfer`            | `Membership.updateOne`          | Tenant membership lookup or atomic state change           |
| `apps/api/src/modules/tenant/people-repository.ts:860` | `finishTransfer`            | `Organization.updateOne`        | Organization-by-ID lookup or atomic owner update          |
| `apps/api/src/modules/tenant/people-repository.ts:882` | `finishTransfer`            | `OwnershipTransfer.updateOne`   | Tenant transfer expiry or state check                     |
| `apps/api/src/modules/tenant/people-repository.ts:912` | `deliverNotice`             | `AuthNotification.findOne`      | Global identity, session or pre-tenant route state        |
| `apps/api/src/modules/tenant/people-repository.ts:925` | `deliverNotice`             | `AuthNotification.updateOne`    | Global identity, session or pre-tenant route state        |
| Total: 108 call sites.                                 |

## Test evidence

| Property                                                                                                               | Test name                                                                                                                                                                                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `$gt`, `$ne`, `$where`, `$regex` in filter, sort and cursor parameters return 400; driver rejects executable operators | `rejects filter, sort and malformed cursor injection at list routes`; `keeps guarded tenant reads and writes inside organization, live-row and scope boundaries`; `rejects executable filter operators and unsafe sort keys before a database call`            |
| Malformed, tampered or cross-list/user cursor returns 400                                                              | `rejects filter, sort and malformed cursor injection at list routes`; `rejects a signed cursor after tampering or reuse on another list or user`                                                                                                               |
| Foreign resource IDs return 404; list results exclude foreign rows                                                     | `isolates every organization and role route between two accounts`; `returns 403 for forbidden member actions and 404 for other-tenant invitation and transfer IDs`; `keeps guarded tenant reads and writes inside organization, live-row and scope boundaries` |
| Organization, live-row and scope filters compose with `$and`                                                           | `composes tenant filters and rejects client operators`; `keeps guarded tenant reads and writes inside organization, live-row and scope boundaries`; `prepends tenant and live-row matches to aggregation and every lookup`                                     |

The `$and` claim applies to tenant-owned calls through `tenantQuery()` and the tenant aggregation helper. Pre-tenant and global lookups have no organization predicate. Organization-by-ID lookups use the organization's own `_id` and live-row predicate. Memberships, invitations and transfers have no soft-delete field. No deployed Vercel API function bundle is present locally; deployed tracing remains unverified.
