import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const skill = await readFile(new URL("../SKILL.md", import.meta.url), "utf8");

test("follow-up instructions place admission before the display-producing callback", () => {
  const checkpoint = skill.indexOf("## Before suggestions are shown: admission checkpoint");
  const route = skill.indexOf("## Dedicated proposal route and limits");
  const callback = skill.indexOf("proposeFollowUpTasks({");
  assert.ok(checkpoint > 0 && route > checkpoint && callback > route);
  for (const obligation of [
    "Prepare Failure Gate admission", "Prepare Regression Guard coverage",
    "Seal and guard every candidate", "Check the dedicated publication capability",
    "Refuse incomplete publication",
  ]) assert.ok(skill.includes(obligation), obligation);
  assert.match(skill, /do not call the proposal\s+API for that batch/);
});

test("follow-up instructions preserve the dedicated API lifecycle and recovery restrictions", () => {
  for (const obligation of [
    "up to 3", "automatic current-task parent linkage", "required `category`",
    "already lists downstream dependent tasks", "one-shot per assigned project task",
    "Never repeat it after uncertain or partial outcomes",
    "reconcile uncertainty using available platform",
    "unresolved outcomes are not success",
    "no custom association",
    "system reminder explicitly offers it", "one call per offer",
    "markFollowUpTaskObsolete", "archived suggestions",
    "not `bulkCreateProjectTasks` or", "`createProjectTask`",
  ]) assert.ok(skill.includes(obligation), obligation);
  assert.doesNotMatch(skill, /Associate returned references separately|complete exact host readback/);
});

test("follow-up instructions require scope-based guard review and post-Start preflight without invented authority", () => {
  for (const obligation of [
    "every material component", "exactly one",
    "justified permitted N/A", "pure-test-only self-satisfaction",
    "Wholly excluded work", "verifiable applicable approval",
    "first\naction after Start",
    "before implementation or validation workloads",
    "required revision-bound requirement-to-delivery handoff",
    "verification is\noptional", "owner-directed gate-maintenance exception",
    "not native\nStart interception",
  ]) assert.ok(skill.includes(obligation), obligation);
});
