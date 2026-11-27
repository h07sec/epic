/**
 * Payload-first security rule verification matrix for Epic Walls.
 * Mirrors the 12 Dirty Dozen payloads in security_spec.md and validates
 * client/server boundary invariants before Firestore submission.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: 'products' | 'settings' | 'orders' | 'admins';
  operation: 'create' | 'update' | 'get' | 'list';
  expected: 'PERMISSION_DENIED';
  reason: string;
}

export const DIRTY_DOZEN_MATRIX: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Product Create',
    collection: 'products',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'isAdmin() requires authenticated verified email',
  },
  {
    id: 2,
    name: 'Non-Admin Product Price Tamper',
    collection: 'products',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    reason: 'Product mutations strictly restricted to isAdmin()',
  },
  {
    id: 3,
    name: 'Shadow Field Injection on Product',
    collection: 'products',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'isValidProduct enforces data.keys().hasOnly(allowedKeys)',
  },
  {
    id: 4,
    name: 'ID Poisoning on Product',
    collection: 'products',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'isValidId rejects >128 chars or non-[a-zA-Z0-9_-]',
  },
  {
    id: 5,
    name: 'Order Identity Spoofing',
    collection: 'orders',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'incoming().userId == request.auth.uid enforced on create',
  },
  {
    id: 6,
    name: 'Order Status Shortcutting',
    collection: 'orders',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: "incoming().status == 'pending_verification' enforced on create",
  },
  {
    id: 7,
    name: 'Missing Payment Screenshot',
    collection: 'orders',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'paymentScreenshotUrl requires >= 20 chars',
  },
  {
    id: 8,
    name: 'Blanket Order List Scraping',
    collection: 'orders',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    reason: 'allow list requires resource.data.userId == request.auth.uid || isBootstrappedAdminEmail()',
  },
  {
    id: 9,
    name: 'Cross-User Order Read',
    collection: 'orders',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    reason: 'allow get restricts PII read to existing().userId == request.auth.uid || isAdmin()',
  },
  {
    id: 10,
    name: 'Customer Order Total Tampering',
    collection: 'orders',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    reason: 'allow update on orders restricted to isAdmin() with only status/updatedAt mutable',
  },
  {
    id: 11,
    name: 'Unverified Admin Email Spoof',
    collection: 'products',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'isBootstrappedAdminEmail() requires request.auth.token.email_verified == true',
  },
  {
    id: 12,
    name: 'Self-Assigned Admin Escalation',
    collection: 'admins',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'No create/update/delete rules allowed on /admins/{adminId}',
  },
];
