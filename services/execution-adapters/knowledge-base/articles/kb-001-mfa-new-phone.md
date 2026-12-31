---
id: KB-001
title: MFA sign-in fails after a phone change
keywords: mfa, multi-factor, authenticator, new phone, phone change, replaced phone, sign-in, verification code, push notification
audience: service-desk
---

# MFA sign-in fails after a phone change

## Symptoms

- The user changed or reset their phone and can no longer approve sign-in requests.
- The Microsoft Authenticator app on the new phone shows no ACME account, or codes are rejected.
- Sign-in stops at "Approve sign in request" or "Enter code".

## Likely cause

The authenticator registration belongs to the old phone. Authenticator accounts are not moved to a new phone unless the user backed them up and restored them. The account itself is usually enabled and healthy.

## What to check

1. **Account status.** Confirm the account is enabled. A disabled account is a different problem: escalate to Tier 2.
2. **Registered sign-in methods.** List the user's registered methods. Look for:
   - a Microsoft Authenticator registration whose device name matches the old phone;
   - whether any other method is still usable (for example a phone number for SMS or a FIDO2 key).
3. **Managed devices.** Check the user's devices in Intune. A recently enrolled phone with a new name, and the old phone no longer syncing, supports the phone-change explanation.

## Resolution (performed by a Tier 2 analyst, not by the service desk agent)

1. Verify the user's identity using the ACME identity verification procedure.
2. Ask Tier 2 to require re-registration of MFA for the user. This removes the old authenticator registration.
3. The user signs in on a trusted device, registers Microsoft Authenticator on the new phone, and confirms a test sign-in.
4. If the user still has a working fallback method, they can register the new phone themselves from the security info page instead.

## Notes for the service desk

- Do not reset MFA or change sign-in methods from the service desk. Report findings and recommend the steps above.
- Record which methods were registered and which device names were seen, so Tier 2 can act without repeating the checks.
