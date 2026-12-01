# Firestore Security Specification

## 1. Data Invariants
1. Public profile data (`users_public/{userId}`) contains zero PII (`email`, `phone`, `address`). Private PII (`users_private/{userId}`) is strictly readable and writable only by `request.auth.uid == userId`.
2. Every post (`posts/{postId}`), story (`stories/{storyId}`), and comment (`posts/{postId}/comments/{commentId}`) must have `authorId == request.auth.uid`, valid bounded string lengths, and server-verified timestamps (`request.time`).
3. Likes (`posts/{postId}/likes/{userId}`) require `userId == request.auth.uid` and must atomically synchronize `posts/{postId}.likesCount` (`+1` on create, `-1` on delete) via `getAfter` / `existsAfter`.
4. Comments (`posts/{postId}/comments/{commentId}`) must atomically increment `posts/{postId}.commentsCount` (`+1`) via `getAfter`.
5. Messenger threads (`chats/{chatId}`) and messages (`chats/{chatId}/messages/{messageId}`) are strictly isolated to the two participants (`p1Id`, `p2Id`). Non-participants cannot read, list, create, or update messages.
6. Friendships (`friendships/{friendshipId}`) are strictly bounded to the two participants (`u1Id`, `u2Id` in sorted `participants` array). Only the `requesterId` can create a `pending` request, only the `recipientId` can transition `pending -> accepted`, `accepted` is a terminal status state, and either participant can delete/unfriend/cancel.
7. All `allow list` rules evaluate `resource.data` directly without `get()`/`exists()` lookups to prevent O(n) cost explosions and unauthorized scraping.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unverified or Anonymous Write**: Creating a `posts` doc without `email_verified == true`.
2. **Identity Spoofing on Post**: Creating a `posts` doc with `authorId: "victim_uid"`.
3. **Shadow Field Injection on Public User**: Updating `users_public/{uid}` with an extra field `{ isAdmin: true }`.
4. **PII Leak Attempt**: Reading `users_private/{otherUid}` as a signed-in non-owner.
5. **Client Timestamp Forgery**: Creating a `posts` doc with a backdated `createdAt` instead of `request.time`.
6. **Non-Atomic Like Inflation**: Updating `posts/{postId}.likesCount` directly without creating `posts/{postId}/likes/{uid}`.
7. **Orphaned Like**: Creating `posts/{postId}/likes/{uid}` without incrementing `posts/{postId}.likesCount` in the same batch.
8. **ID Poisoning**: Creating `users_public/{1500_char_id}` or `posts/{invalid$id}`.
9. **Denial of Wallet Payload**: Submitting a `caption` > 2000 chars or `mediaUrl` > 500 chars.
10. **Non-Participant Chat Read**: Listing or getting `chats/{chatId}/messages` when `request.auth.uid` is neither `p1Id` nor `p2Id`.
11. **Chat Participant Hijack**: Updating `chats/{chatId}` to replace `p2Id` with another UID.
12. **Comment Author Impersonation**: Creating a `posts/{postId}/comments/{commentId}` with `authorId != request.auth.uid`.
13. **Self-Accepted Friend Request**: Creating a `friendships/{id}` with `status: 'accepted'` directly, or having `requesterId` update their own `pending` request to `accepted`.
