# Security Specification — Epic Walls

## 1. Data Invariants
1. **Product Integrity**: Only verified administrators (`isAdmin()`) may create, update, or delete `/products/{productId}`. All catalog items enforce positive INR prices, positive weight (`weightKg > 0`) for Shiprocket calculations, valid category allowlist, and bounded string/image sizes.
2. **Store Settings Integrity**: `/settings/store` holds public checkout configuration (`pickupPincode`, `upiId`, `merchantName`, optional `customQrImageUrl`) with no PII. Public reads (`get`) are allowed for checkout; writes are strictly admin-only.
3. **Order Ownership & PII Isolation**: Every `/orders/{orderId}` document contains customer PII (name, email, phone, address) and payment screenshot proof. Only the owning verified user (`existing().userId == request.auth.uid`) or an admin (`isAdmin()`) may `get` or `list` an order. Customers cannot list other customers' orders.
4. **Order Immutability & Status Guard**: Customers may only create orders with `userId == request.auth.uid`, `status == 'pending_verification'`, server timestamps (`createdAt == request.time`), and a mandatory `paymentScreenshotUrl`. Customers cannot alter order totals, items, or verification status after submission; only admins may update order status.
5. **Privilege Separation**: Unverified emails (`email_verified != true`) and unauthenticated callers are blocked from creating orders or performing admin writes. No user can self-assign admin status in `/admins/{adminId}`.

## 2. Dirty Dozen Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Product Create**: Anonymous request creates `/products/hacked` -> `PERMISSION_DENIED`.
2. **Non-Admin Product Price Tamper**: Authenticated non-admin updates `priceInr: 1` on `/products/prod_1` -> `PERMISSION_DENIED`.
3. **Shadow Field Injection on Product**: Admin payload includes extra ghost key `isPromoted: true` -> `PERMISSION_DENIED`.
4. **ID Poisoning on Product**: 200-char document ID or invalid characters `../bad` -> `PERMISSION_DENIED`.
5. **Order Identity Spoofing**: User A attempts to create `/orders/ord_1` with `userId: "user_B"` -> `PERMISSION_DENIED`.
6. **Order Status Shortcutting**: Customer attempts to create `/orders/ord_2` with `status: "payment_verified"` -> `PERMISSION_DENIED`.
7. **Missing Payment Screenshot**: Customer submits order without `paymentScreenshotUrl` or empty string -> `PERMISSION_DENIED`.
8. **Blanket Order List Scraping**: Customer A runs `collection(db, 'orders')` without `where('userId', '==', uid)` -> `PERMISSION_DENIED`.
9. **Cross-User Order Read**: Customer A attempts `getDoc(doc(db, 'orders', 'user_B_order'))` -> `PERMISSION_DENIED`.
10. **Customer Order Total Tampering**: Customer updates `totalInr: 1` after creating an order -> `PERMISSION_DENIED`.
11. **Unverified Admin Email Spoof**: Caller with matching email string but `email_verified: false` attempts admin write -> `PERMISSION_DENIED`.
12. **Self-Assigned Admin Escalation**: Non-admin writes `/admins/{uid}` to grant themselves admin privileges -> `PERMISSION_DENIED`.
