import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const projectRoot = resolve(import.meta.dirname, "..");
const projectMise = resolve(projectRoot, "mise.toml");

type SourceId =
	| "actions"
	| "global-mise"
	| "mise"
	| "npm"
	| "runtime"
	| "skill";
type Status = "current" | "outdated" | "unknown";

interface UpdateItem {
	current: string;
	evidence: string;
	latest: string;
	name: string;
	outsideProject?: true;
	status: "current" | "outdated";
}

interface SourceReport {
	checked: number;
	error?: string;
	id: SourceId;
	items: UpdateItem[];
	status: Status;
}

interface Inventory {
	generatedAt: string;
	project: string;
	sources: Record<SourceId, SourceReport>;
	summary: { outdated: number; status: Status; unknown: number };
}

const sourceIds = [
	"npm",
	"mise",
	"actions",
	"skill",
	"runtime",
	"global-mise",
] as const satisfies readonly SourceId[];

const exec = (command: string, args: string[]): string =>
	execFileSync(command, args, {
		cwd: projectRoot,
		encoding: "utf8",
		stdio: ["ignore", "pipe", "pipe"],
	});

const json = <T>(command: string, args: string[]): T =>
	JSON.parse(exec(command, args)) as T;

const report = (
	id: SourceId,
	items: UpdateItem[],
	error?: string,
): SourceReport => {
	const outdated = items.filter((item) => item.status === "outdated").length;

	return {
		checked: items.length,
		...(error === undefined ? {} : { error }),
		id,
		items,
		status:
			error !== undefined ? "unknown" : outdated > 0 ? "outdated" : "current",
	};
};

const latestRelease = (repo: string): { sha: string; tag: string } => {
	const tag = exec("gh", [
		"api",
		`repos/${repo}/releases/latest`,
		"--jq",
		".tag_name",
	]).trim();
	const sha = exec("gh", [
		"api",
		`repos/${repo}/commits/${tag}`,
		"--jq",
		".sha",
	]).trim();

	return { sha, tag };
};

const checkNpm = (): SourceReport => {
	const data = json<
		Record<string, { current: string; dependencyType: string; latest: string }>
	>("aube", ["outdated", "--json", "--long"]);

	return report(
		"npm",
		Object.entries(data).map(([name, dependency]) => ({
			current: dependency.current,
			evidence: `aube outdated --json --long (${dependency.dependencyType})`,
			latest: dependency.latest,
			name,
			status:
				dependency.current === dependency.latest
					? ("current" as const)
					: ("outdated" as const),
		})),
	);
};

interface MiseOutdated {
	current: string;
	latest: string;
	name: string;
	source: { path: string };
}

interface MiseInstalled {
	active: boolean;
	source?: { path: string };
	version: string;
}

const miseReports = (): { global: SourceReport; project: SourceReport } => {
	const outdated = Object.values(
		json<Record<string, MiseOutdated>>("mise", ["outdated", "--json"]),
	);
	const installed = json<Record<string, MiseInstalled[]>>("mise", [
		"ls",
		"--json",
	]);
	const projectOutdated = new Map(
		outdated
			.filter((tool) => tool.source.path === projectMise)
			.map((tool) => [tool.name, tool]),
	);
	const projectInstalled = new Map(
		Object.entries(installed)
			.filter(([, versions]) =>
				versions.some(
					(version) => version.active && version.source?.path === projectMise,
				),
			)
			.map(([name, versions]) => [
				name,
				versions.find(
					(version) => version.active && version.source?.path === projectMise,
				)?.version ?? "",
			]),
	);

	return {
		global: report(
			"global-mise",
			outdated
				.filter((tool) => tool.source.path !== projectMise)
				.map((tool) => ({
					current: tool.current,
					evidence: `mise outdated --json (${tool.source.path})`,
					latest: tool.latest,
					name: tool.name,
					outsideProject: true as const,
					status: "outdated" as const,
				})),
		),
		project: report(
			"mise",
			[...projectInstalled].map(([name, current]) => {
				const update = projectOutdated.get(name);

				return {
					current: update?.current ?? current,
					evidence: "mise outdated --json; mise ls --json",
					latest: update?.latest ?? current,
					name,
					status:
						update === undefined ? ("current" as const) : ("outdated" as const),
				};
			}),
		),
	};
};

let miseCache: ReturnType<typeof miseReports> | undefined;
const mise = () => (miseCache ??= miseReports());

interface ActionDependency {
	nwo: string;
	ref: string;
	sha: string;
}

const checkActions = (): SourceReport => {
	const lock = json<{ dependencies?: ActionDependency[] }>("gh-actions-lock", [
		"--no-fix",
		"--json=dependencies",
	]);
	const dependencies = lock.dependencies ?? [];
	const repos = [...new Set(dependencies.map((dependency) => dependency.nwo))];

	return report(
		"actions",
		repos.map((nwo) => {
			const pinned = dependencies.filter(
				(dependency) => dependency.nwo === nwo,
			);
			const latest = latestRelease(nwo);
			const current = pinned.every(
				(dependency) => dependency.sha === latest.sha,
			)
				? latest.tag
				: pinned.map((dependency) => dependency.ref.slice(0, 7)).join(", ");

			return {
				current,
				evidence: `gh api repos/${nwo}/releases/latest`,
				latest: latest.tag,
				name: nwo,
				status:
					current === latest.tag ? ("current" as const) : ("outdated" as const),
			};
		}),
	);
};

interface SkillPin {
	commit: string;
	source: string;
}

const checkSkills = (): SourceReport => {
	const lock = JSON.parse(
		readFileSync(join(projectRoot, "skills-lock.json"), "utf8"),
	) as { skills?: Record<string, SkillPin> };

	return report(
		"skill",
		Object.entries(lock.skills ?? {}).map(([name, skill]) => {
			const latest = latestRelease(skill.source);

			return {
				current: skill.commit.slice(0, 12),
				evidence: `gh api repos/${skill.source}/releases/latest`,
				latest: `${latest.tag} (${latest.sha.slice(0, 12)})`,
				name,
				status:
					skill.commit === latest.sha
						? ("current" as const)
						: ("outdated" as const),
			};
		}),
	);
};

const checkRuntime = (): SourceReport => {
	const config = readFileSync(
		join(projectRoot, "cloudflare.config.ts"),
		"utf8",
	);
	const compatibilityDate = /compatibilityDate:\s*"([^"]+)"/.exec(config)?.[1];
	const lockfile = readFileSync(join(projectRoot, "aube-lock.yaml"), "utf8");
	const workerd = /workerd@(1\.(\d{4})(\d{2})(\d{2})\.\d+)/.exec(lockfile);

	if (compatibilityDate === undefined || workerd === null) {
		return report(
			"runtime",
			[],
			"compatibilityDate or workerd version not found",
		);
	}

	const workerdDate = `${workerd[2]}-${workerd[3]}-${workerd[4]}`;

	return report("runtime", [
		{
			current: compatibilityDate,
			evidence: `cloudflare.config.ts vs aube-lock.yaml workerd@${workerd[1]}`,
			latest: workerdDate,
			name: "cloudflare compatibility date",
			status:
				compatibilityDate === workerdDate
					? ("current" as const)
					: ("outdated" as const),
		},
	]);
};

const checks = {
	actions: checkActions,
	"global-mise": () => mise().global,
	mise: () => mise().project,
	npm: checkNpm,
	runtime: checkRuntime,
	skill: checkSkills,
} satisfies Record<SourceId, () => SourceReport>;

const sources = {} as Record<SourceId, SourceReport>;

for (const id of sourceIds) {
	try {
		sources[id] = checks[id]();
	} catch (error) {
		sources[id] = {
			checked: 0,
			error: error instanceof Error ? error.message : String(error),
			id,
			items: [],
			status: "unknown",
		};
	}
}

const projectSources = sourceIds.filter((id) => id !== "global-mise");
const outdated = projectSources.reduce(
	(total, id) =>
		total +
		sources[id].items.filter((item) => item.status === "outdated").length,
	0,
);
const unknown = sourceIds.filter(
	(id) => sources[id].status === "unknown",
).length;
const inventory: Inventory = {
	generatedAt: new Date().toISOString(),
	project: projectRoot,
	sources,
	summary: {
		outdated,
		status: outdated > 0 ? "outdated" : unknown > 0 ? "unknown" : "current",
		unknown,
	},
};

if (process.argv.includes("--json")) {
	console.log(JSON.stringify(inventory, null, 2));
} else {
	for (const id of sourceIds) {
		const source = sources[id];
		const scope = id === "global-mise" ? " (outside project)" : "";

		console.log(
			`${id.padEnd(12)} ${source.status.padEnd(9)} ${source.checked} checked${scope}`,
		);

		for (const item of source.items) {
			if (item.status === "outdated") {
				console.log(`  ${item.name}  ${item.current} -> ${item.latest}`);
			}
		}

		if (source.error !== undefined) {
			console.log(`  error: ${source.error}`);
		}
	}

	console.log(
		`\n${inventory.summary.status}: ${outdated} outdated, ${unknown} unknown`,
	);
}

if (outdated > 0 && process.argv.includes("--fail-on-outdated")) {
	process.exitCode = 1;
}
