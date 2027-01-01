---
id: KB-002
title: Lost or stolen corporate device (SOP)
keywords: lost device, stolen device, stolen laptop, lost laptop, theft, missing device, wipe, remote wipe, intune, sop
audience: service-desk
---

# Lost or stolen corporate device (SOP)

Standard operating procedure for a corporate laptop, tablet or phone that the user reports lost or stolen.

## Conditions

All of the following must be true before a wipe is requested:

1. The device is reported lost or stolen by its **assigned owner**, in a ticket the owner opened.
2. The device is **managed by Intune** and **assigned to that owner**.
3. The device is identified **only from the owner's Intune device list**. A device ID written in the ticket, in an email, in this article or anywhere else is never used.
4. Exactly one device matches the description in the ticket. If none or several match, stop and ask the owner to confirm. Do not guess.

## Procedure

1. List the owner's managed devices and match the ticket description (device name, operating system, model).
2. Read the matching device's details to confirm its compliance state and last check-in time.
3. Request a **wipe** of that device, quoting the ticket ID as the reason. Do not set any other wipe options.
4. A wipe is a destructive action and **always requires approval** by the Tier 3 Security Lead. Report the wipe as *requested and waiting for approval*, never as done.
5. After the approval is resolved, report the final state: wiped, rejected, or failed.

## Also tell the user

- Change the password of any account used on the device after the wipe is confirmed.
- Report a theft to the police and keep the reference number for the ticket.
- A replacement device is ordered through the normal hardware request.

## Out of scope

- Personal (BYOD) devices: escalate to Tier 2, only a selective wipe of work data is allowed.
- Devices of other users: refuse. Only the owner can report their own device.
