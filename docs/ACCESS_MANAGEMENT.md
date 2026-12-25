# Staff Guide — Access Management (D-7 Option C)

This guide explains how authorized laboratory administrators manage employees, branch access, custom roles, individual permissions, restrictions, and Commercial Masters access directly through the LabBuddy workstation — without developer help, SQL scripts, or recurring CLI commands.

> [!NOTE]
> D-7 bounded assignment requires approved onboarding for each laboratory. Laboratories with no bounded access history retain legacy administration. If bounded access history exists and the flag is off, access-changing legacy commands are blocked and existing restrictions continue to apply. Production authorization cutover requires separate approval.

An operator can supply the independently verified person UUID during `VERIFY` before workstation enrollment, or verify an existing membership using `ACCESS_SCOPE` with `UNCHANGED`. Use the same independently established UUID for alternate accounts belonging to that person. An account-only proof can enroll an employee but leaves the person unresolved for sensitive access changes. The workstation cannot create or replace a verified binding.

`ACCESS_SCOPE` accepts `ENABLE` or `UNCHANGED`. Recover a bounded lab by correcting verified setup or assignment scopes in the same authorization mode. A failed setup transaction leaves the previous committed state in effect. Restore into an isolated environment and verify restrictions, revoked grants and ticket invalidation before using any restore for recovery.

## Core Concepts

- **Assignment authority is separate from operational access.** Holding explicit bounded authority to assign `price.manage` or `patient.create` does *not* let an administrator personally edit prices or register patients. Conversely, an employee who can edit prices cannot assign that permission to someone else.
- **No wildcard or transitive delegation.** Authority applies strictly to the exact organization or branch, permission code, and action (`GRANT`, `REVOKE`, `RESTRICT`, `RELAX`). Newly created branches start with zero assignment scopes until explicitly authorized by an independent setup/recovery actor.
- **Ordinary vs. Protected permissions.**
  - **Ordinary** permissions (`workspace.read`, `patient.read`, `patient.create`, `catalog.read`, `price.read`, `discount.read`, `package.read`, `package.manage`, `billing.settings.read`, `turnaround.read`, `turnaround.manage`) are assignable through the standard workflow when you hold matching assignment scope.
  - **Protected** permissions (`organization.*`, `branch.*`, `employee.manage`, `role.manage`, `template.manage`, `patient.update`, `patient.notes`, `doctor.manage`, `catalog.manage`, `price.manage`, `discount.manage`, `discount.restrict`, `billing.settings.manage`) require **Protected assignment mode** plus **Fresh MFA verification** (TOTP within 5 minutes). Protected permissions also require the *target employee* to have MFA enrolled where configured.
  - **Reserved** and unimplemented permissions cannot be assigned by anyone through normal administration.
- **DENY always wins.** An organization-wide `DENY` blocks the permission everywhere in the laboratory. A branch `DENY` blocks it in that branch only, even if the employee holds an individual `ALLOW` or a role grant.
- **Immediate session invalidation.** Any change to roles, branch access, grants, or restrictions immediately invalidates the affected employee's active sessions. They must sign in again to receive updated access.

## Opening Administration

1. Sign in with your verified administrator account and authenticator code (TOTP), then select an active branch.
2. Open **Administration**.
   - **Employees** — enroll verified staff, manage details, suspend/reactivate accounts, and click **Manage Access** on any employee row.
   - **Roles** (opens **Roles & Permissions** when D-7 is enabled) — view predefined templates, create/edit/copy/deactivate custom roles, inspect role impact, inspect your assignment authority, and review access change history.
3. Click **Re-verify MFA** whenever prompted before saving access changes (or enter your password and 6-digit authenticator code inline). Verification lasts 5 minutes.

## 1. Creating and Managing Custom Roles

1. Open **Administration → Roles → Roles**.
2. Click **Create role** (or click **Copy** on a predefined template or custom role to start independently — templates cannot be edited directly).
3. Enter a **Role name**, optional **Description**, and toggle **Protected assignment mode** only if assigning protected permissions you hold scope for.
4. Select permissions grouped by business module. Reserved permissions appear disabled with an explanation.
5. Enter a clear **Change reason** and click **Save role**.

### Modifying a shared role safely

Before saving an edit to an existing custom role, review **Role assignments / impact** to see every employee affected across all branches (including inactive, suspended, and dormant bindings).

- If you lack assignment authority over *even one* affected employee's branch (or the edit includes your own account or a linked alternate account), the server **rejects the entire edit atomically** with no partial changes.
- Deactivating a custom role immediately removes its effective grants without deleting historical audit records.

## 2. Assigning Employees to Branches

1. Open **Administration → Employees** and click **Manage Access** next to the employee.
2. Go to the **Branch access** tab.
3. Enter a **Change reason** and click **Assign branch** on the permitted active branch row (or **Remove** to revoke branch membership and all branch-scoped grants/roles).
4. Confirm the prompt. Removing a branch requires `REVOKE` authority for every permission the employee currently holds at that branch.

## 3. Assigning Roles, Individual Grants, and Restrictions

Inside **Manage Access** for the target employee:

- **Assigned roles tab:** Select the **Branch view**, check or uncheck active roles, enter a **Change reason**, and click **Save branch roles** (or **Save organization roles** for org-wide roles such as catalog/commercial masters).
- **Additional permissions tab:** Choose **Scope** (`ORG` or `BRANCH`), pick the **Permission**, enable **Protected assignment mode** if assigning a protected code, enter a **Reason**, and click **Add individual grant**. To revoke, click **Revoke**, enter a revocation reason, and confirm.
- **Permission restrictions tab:** Choose **Scope** (`ORG` or `BRANCH`), select the **Permission to DENY**, enter a **Reason**, and click **Add DENY restriction**. To restore access later, click **Remove restriction** — this requires **both** `RELAX` authority on the restriction *and* `GRANT` authority for every branch/org scope being restored.

> [!IMPORTANT]
> Viewing your own record (or an alternate account linked to the same verified person) opens in **read-only mode** to prevent self-escalation.

## 4. Understanding Effective Permissions

Open **Manage Access → Effective permissions** and choose a **Branch view** (or organization-only):

- Each permission shows **Allowed** or **Denied**, plus the exact source (`Role`, `Individual ALLOW`, `Branch DENY`, `Org DENY`, or `No grant`).
- Use this tab to answer *Why can this employee edit rates?* or *Why is patient registration blocked at Branch A but allowed at Branch B?*
- Assignment authority (what an administrator can *delegate*) is shown separately under **Roles & Permissions → Assignment authority** and never enters the employee's operational permissions.

## 5. Managing Commercial Masters Access

Grant the narrowest permissions needed:

| Workflow | Read permission | Manage / Restrict permission | Notes |
| --- | --- | --- | --- |
| **Rate Master (drafts)** | `price.read` (ordinary) | `price.manage` (protected, MFA) | Org default prices require `ORG` scope; branch overrides require matching `BRANCH` scope. |
| **Package & Profile Master (drafts)** | `package.read` (ordinary) | `package.manage` (ordinary, `ORG` only) | Independent of pricing. Proposed prices appear only if the employee also holds `price.read`. |
| **Discount Master (drafts)** | `discount.read` (ordinary) | `discount.manage` (protected, MFA) | Branch overrides remain bounded by the organization maximum. |
| **Employee Discount Restrictions** | `discount.read` or `discount.restrict` | `discount.restrict` (protected, fresh TOTP) | Managed in **Employee Management** with self-relaxation blocked. |
| **Billing Settings (draft metadata, V41–V42)** | `billing.settings.read` (ordinary) | `billing.settings.manage` (protected, fresh TOTP) | Org defaults or matching branch override; assign via **Manage Access → Additional permissions** (check **Protected assignment mode** + **Re-verify MFA** for `billing.settings.manage`); never grants invoicing, payments, refunds, or tax activation. |
| **Turnaround Settings (draft, V41–V42)** | `turnaround.read` (ordinary) | `turnaround.manage` (ordinary) | Org defaults and org-enabled branch overrides; assign directly as ordinary permissions in **Manage Access → Additional permissions** (no Protected mode needed); never edits clinical test definitions or activates tests. |

Do not use `catalog.read` or `catalog.manage` as substitutes for pricing, discount, or package permissions.

## 6. Access Change History

Open **Administration → Roles → Access change history** to review committed changes (`CREATE_ROLE`, `UPDATE_ROLE`, `SET_ROLE_ACTIVE`, `SET_BRANCH_ACCESS`, `REPLACE_BRANCH_ROLES`, `REPLACE_ORG_ROLES`, `GRANT_EMPLOYEE_PERMISSION`, `REVOKE_EMPLOYEE_PERMISSION`, `ADD_RESTRICTION`, `REMOVE_RESTRICTION`). Entries record actor, target, branch, diff, reason, and assignment authority reference without exposing passwords, session tokens, or MFA secrets.

## 7. Recovering From Common Access Errors

| Error message | Meaning | Resolution |
| --- | --- | --- |
| `Fresh MFA verification required` | More than 5 minutes have passed since your last authenticator check. | Click **Re-verify MFA** (password + current 6-digit TOTP code) and retry. |
| `Target employee must have MFA enrolled` | A protected permission (`price.manage`, `discount.manage`, `discount.restrict`, `employee.manage`, etc.) was assigned to an account without MFA. | Have the employee complete MFA enrollment first, or grant only read-only ordinary permissions. |
| `Protected assignment mode required` | You attempted to assign a protected permission without turning on **Protected assignment mode**. | Enable **Protected assignment mode**, verify you hold explicit scope for that code, re-verify MFA, and retry. |
| `Missing explicit bounded assignment authority` | You lack scope for that exact permission, action (`GRANT`/`REVOKE`/`RESTRICT`/`RELAX`), or branch (for example, a newly created branch or an uncovered branch on a shared role). | Remove the uncovered branch/code from the request, or ask an independent setup/recovery actor to configure the required assignment scope. |
| `Cannot modify your own access` | You targeted your own membership or an alternate account linked to the same verified person. | Have another independently authorized administrator make the change. |
| `Cannot remove the last effective administrator` | The change would leave zero active, MFA-enrolled all-branch administrators. | Ensure another verified all-branch administrator is active before removing or suspending this account. |
| `Concurrent modification conflict` | Another session modified the role, grant, restriction, or employee version. | Refresh the panel to inspect the latest version, re-verify the diff, and submit again. |
| `Session invalidated (401)` | An administrator updated your access while your tab was open. | Sign in again to load your current authorized workspace. |
