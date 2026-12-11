import { SITE_URL } from "@/lib/site";
import type { CheckResult } from "@/lib/types";
import { upgradeCommands } from "@/lib/upgrade-commands";

/**
 * HowTo JSON-LD for the "Upgrade commands" card on /check/{version}.
 * Steps are the same copy-paste blocks the page shows, in the same order, built from the
 * versions the report already named. Nothing new is claimed about fixes.
 */
export function upgradeHowToJsonLd(result: CheckResult) {
  const commands = upgradeCommands({
    recommended: result.recommendedVersion,
    minimumFixed: result.minimumFixedVersion,
    branchLatest: result.support.latestPatch,
  });
  const target = result.recommendedVersion ?? result.support.latestPatch ?? result.minimumFixedVersion;
  const name = target
    ? `How to upgrade PHP ${result.version} to PHP ${target}`
    : `How to check the installed PHP version (PHP ${result.version} report)`;
  return {
    "@context": "https://schema.org",
    "@type": "HowTo",
    name,
    description: `Copy-paste commands from the PHP ${result.version} security report. They do not claim a CVE is fixed, and this site does not run them.`,
    url: new URL(`/check/${result.version}`, SITE_URL).toString(),
    step: commands.map((command, index) => ({
      "@type": "HowToStep",
      position: index + 1,
      name: command.title,
      text: `${command.command}\n${command.note}`,
    })),
  };
}
