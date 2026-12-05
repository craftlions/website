import type { Db } from "./database.ts";

export class DomainError extends Error {
	override name = "DomainError";

	constructor(
		public code:
			| "AlreadyExists"
			| "Conflict"
			| "Forbidden"
			| "InvalidTransition"
			| "NotFound"
			| "Validation",
		message: string,
		options?: ErrorOptions,
	) {
		super(message, options);
	}
}

export const assertAdminUser = async (db: Db, actorId: string) => {
	const actor = await db.query.user.findFirst({
		columns: { id: true, role: true },
		where: { id: actorId },
	});

	if (actor?.role !== "admin") {
		throw new DomainError("Forbidden", "Only admins can perform this action.");
	}
};
