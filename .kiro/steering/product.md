# Product

Vantar is a runtime authority layer for AI agents. It decides, at the moment an agent asks for a protected action, whether that action is allowed, needs a person's approval, or is blocked.

Thesis: **Declared Permissions ≠ Effective Authority.** A permission on paper does not show what an agent can actually do once its tools, identity and target are combined.

Decisions: `ALLOW`, `REQUIRE_APPROVAL`, `BLOCK`. Default is deny.

First use case (MVP): an ACME Corp Security Desk agent, `Claw-SD-01`, works support tickets against Microsoft Entra ID, Intune and a knowledge base. Three scenarios: normal MFA support (`ALLOW`), a stolen-device wipe (`REQUIRE_APPROVAL`), and tool poisoning with unauthorized access (`BLOCK`).

Out of scope for the MVP: production hardening, multi-tenant operation, automated detection of malicious content.

Details: [overview](../../docs/00-overview/overview.md), [product vision](../../docs/00-overview/product-vision.md), [use cases](../../docs/00-overview/use-cases.md), [MVP scope](../../docs/06-team/scope-summary.md).
