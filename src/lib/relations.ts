import { defineRelations } from "drizzle-orm";
import * as schema from "./schema.ts";

export const relations = defineRelations(schema, (r) => ({
	account: {
		user: r.one.user({
			from: r.account.userId,
			to: r.user.id,
		}),
	},
	organization: {
		data: r.one.organizationMetadata({
			from: r.organization.id,
			to: r.organizationMetadata.organizationId,
		}),
		members: r.many.member({
			from: r.organization.id,
			to: r.member.organizationId,
		}),
		invitations: r.many.invitation({
			from: r.organization.id,
			to: r.invitation.organizationId,
		}),
		projects: r.many.projects({
			from: r.organization.id,
			to: r.projects.organizationId,
		}),
		invoices: r.many.invoices({
			from: r.organization.id,
			to: r.invoices.organizationId,
		}),
		files: r.many.files({
			from: r.organization.id,
			to: r.files.organizationId,
		}),
	},
	member: {
		user: r.one.user({
			from: r.member.userId,
			to: r.user.id,
			optional: false,
		}),
		organization: r.one.organization({
			from: r.member.organizationId,
			to: r.organization.id,
		}),
	},
	invitation: {
		user: r.one.user({
			from: r.invitation.inviterId,
			to: r.user.id,
		}),
		organization: r.one.organization({
			from: r.invitation.organizationId,
			to: r.organization.id,
		}),
	},
	session: {
		user: r.one.user({
			from: r.session.userId,
			to: r.user.id,
		}),
	},
	user: {
		accounts: r.many.account({
			from: r.user.id,
			to: r.account.userId,
		}),
		sessions: r.many.session({
			from: r.user.id,
			to: r.session.userId,
		}),
		memberships: r.many.member({
			from: r.user.id,
			to: r.member.userId,
		}),
	},
	organizationMetadata: {
		organization: r.one.organization({
			from: r.organizationMetadata.organizationId,
			to: r.organization.id,
		}),
	},
	projects: {
		organization: r.one.organization({
			from: r.projects.organizationId,
			to: r.organization.id,
		}),
		phases: r.many.phases({
			from: r.projects.id,
			to: r.phases.projectId,
		}),
	},
	phases: {
		project: r.one.projects({
			from: r.phases.projectId,
			to: r.projects.id,
		}),
		invoices: r.many.invoices({
			from: r.phases.id,
			to: r.invoices.phaseId,
		}),
	},
	invoices: {
		organization: r.one.organization({
			from: r.invoices.organizationId,
			to: r.organization.id,
		}),
		phase: r.one.phases({
			from: r.invoices.phaseId,
			to: r.phases.id,
		}),
		stripe: r.one.stripeInvoices({
			from: r.invoices.stripeId,
			to: r.stripeInvoices.id,
		}),
	},
	files: {
		organization: r.one.organization({
			from: r.files.organizationId,
			to: r.organization.id,
			optional: false,
		}),
	},
	stripeInvoices: {
		link: r.one.invoices({
			from: r.stripeInvoices.id,
			to: r.invoices.stripeId,
		}),
		metadata: r.one.organizationMetadata({
			from: r.stripeInvoices.customer,
			to: r.organizationMetadata.stripeCustomerId,
		}),
	},
}));
