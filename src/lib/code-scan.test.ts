import { describe, expect, it } from "vitest";
import {
  COMMAND_INJECTION_LESSON_URL,
  scanPhpCode,
  WPDB_PREPARE_LESSON_URL,
  type CodeScanFinding,
} from "./code-scan";

function findings(code: string): CodeScanFinding[] {
  return scanPhpCode(code).findings;
}

describe("command-injection rule", () => {
  it.each([
    ["exec", "exec($_GET['cmd']);"],
    ["shell_exec", "shell_exec($_GET['cmd']);"],
    ["system", "system($_GET['cmd']);"],
    ["passthru", "passthru($_GET['cmd']);"],
    ["popen", "popen($_GET['cmd'], 'r');"],
    ["proc_open", "proc_open($_GET['cmd'], $descriptors, $pipes);"],
  ] as const)("flags %s() with $_GET", (fn, code) => {
    const result = findings(code);
    expect(result).toHaveLength(1);
    expect(result[0]?.title).toBe(`${fn}() uses request input`);
    expect(result[0]?.severity).toBe("high");
    expect(result[0]?.line).toBe(1);
    expect(result[0]?.snippet).toContain(fn);
    expect(result[0]?.lessonUrl).toBe(COMMAND_INJECTION_LESSON_URL);
    expect(result[0]?.why).toMatch(/heuristic pattern check/i);
    expect(result[0]?.safeExample).toContain("new Process(['git', 'show', $commit])");
    expect(result[0]?.fix).toMatch(/escapeshellarg/i);
  });

  it("flags backtick operator with $_GET", () => {
    const result = findings("echo `ls {$_GET['dir']}`;");
    expect(result).toHaveLength(1);
    expect(result[0]?.title).toBe("Backtick operator uses request input");
    expect(result[0]?.severity).toBe("high");
    expect(result[0]?.lessonUrl).toBe(COMMAND_INJECTION_LESSON_URL);
  });

  it.each([
    ["$_GET", "exec($_GET['cmd']);"],
    ["$_POST", "exec($_POST['cmd']);"],
    ["$_REQUEST", "exec($_REQUEST['cmd']);"],
    ["$_COOKIE", "exec($_COOKIE['cmd']);"],
    ["$request->input()", "exec($request->input('cmd'));"],
    ["request()", "exec(request('cmd'));"],
    ["request()->input()", "exec(request()->input('cmd'));"],
  ])("flags exec() with %s", (_label, code) => {
    expect(findings(code)).toHaveLength(1);
    expect(findings(code)[0]?.severity).toBe("high");
  });

  it("flags a one-hop tainted variable", () => {
    const result = findings(`$cmd = $_GET['cmd'];\nexec($cmd);`);
    expect(result).toHaveLength(1);
    expect(result[0]?.line).toBe(2);
    expect(result[0]?.snippet).toContain("exec($cmd)");
  });

  it("flags backticks with a one-hop tainted variable", () => {
    const result = findings(`$cmd = request()->input('command');\necho \`$cmd\`;`);
    expect(result).toHaveLength(1);
    expect(result[0]?.title).toMatch(/Backtick operator/);
    expect(result[0]?.line).toBe(2);
  });

  it("flags interpolation of a one-hop variable in a double-quoted argument", () => {
    const result = findings(`$dir = $_POST['dir'];\nsystem("ls $dir");`);
    expect(result).toHaveLength(1);
    expect(result[0]?.line).toBe(2);
  });

  it("does not flag input wrapped in escapeshellarg()", () => {
    expect(findings("exec(escapeshellarg($_GET['cmd']));")).toHaveLength(0);
    expect(findings(`$file = $_GET['file'];\nexec('cat ' . escapeshellarg($file));`)).toHaveLength(0);
    expect(findings(`$safe = escapeshellarg($_GET['file']);\nexec('cat ' . $safe);`)).toHaveLength(0);
  });

  it("flags escapeshellcmd() alone at medium severity", () => {
    const result = findings("exec(escapeshellcmd($_GET['cmd']));");
    expect(result).toHaveLength(1);
    expect(result[0]?.severity).toBe("medium");
    expect(result[0]?.title).toMatch(/escapeshellcmd/);
    expect(result[0]?.why).toMatch(/escapeshellcmd/i);
  });

  it("does not flag constant strings", () => {
    expect(findings(`exec('ls -la');\nsystem("id");\necho \`uptime\`;`)).toHaveLength(0);
  });

  it("ignores matches in comments", () => {
    expect(
      findings(`// exec($_GET['cmd'])\n# system($_POST['x'])\n/* passthru($_REQUEST['x']) */\nexec('ls');`),
    ).toHaveLength(0);
  });

  it("ignores matches in single-quoted strings", () => {
    expect(findings(`$help = 'do not run exec($_GET[\\'cmd\\'])';`)).toHaveLength(0);
  });

  it("does not flag Symfony/Laravel Process with array args", () => {
    const code = `use Symfony\\Component\\Process\\Process;
$process = new Process(['git', 'show', $_GET['commit']]);
$process->run();
\\Illuminate\\Support\\Facades\\Process::run(['ls', request('dir')]);`;
    expect(findings(code)).toHaveLength(0);
  });

  it("does not flag proc_open() with an argument array", () => {
    expect(findings("proc_open(['git', 'show', $_GET['c']], $descriptors, $pipes);")).toHaveLength(0);
  });

  it("does not flag method calls such as PDO::exec()", () => {
    expect(findings(`$pdo->exec($_GET['sql']);\nDB::system($_POST['x']);`)).toHaveLength(0);
  });

  it("is case-insensitive for PHP function names", () => {
    const result = findings("Shell_Exec($_GET['cmd']);");
    expect(result).toHaveLength(1);
    expect(result[0]?.title).toBe("shell_exec() uses request input");
  });

  it("does not flag a two-hop variable (heuristic, not a full analyser)", () => {
    expect(findings(`$a = $_GET['cmd'];\n$b = $a;\nexec($b);`)).toHaveLength(0);
  });
});

describe("wpdb-prepare rule", () => {
  it.each(["query", "get_results", "get_row", "get_var", "get_col"] as const)(
    "flags $wpdb->%s() with $_GET in concatenated SQL",
    (method) => {
      const result = findings(`$wpdb->${method}("SELECT * FROM t WHERE id = " . $_GET['id']);`);
      expect(result).toHaveLength(1);
      expect(result[0]?.ruleId).toBe("wpdb-prepare");
      expect(result[0]?.severity).toBe("high");
      expect(result[0]?.title).toBe(`$wpdb->${method}() uses request input without prepare()`);
      expect(result[0]?.line).toBe(1);
      expect(result[0]?.lessonUrl).toBe(WPDB_PREPARE_LESSON_URL);
      expect(result[0]?.why).toMatch(/heuristic pattern check/i);
      expect(result[0]?.fix).toMatch(/%s/);
      expect(result[0]?.fix).toMatch(/%d/);
      expect(result[0]?.safeExample).toContain("$wpdb->prepare(");
    },
  );

  it.each([
    ["$_POST interpolation", `$wpdb->get_results("SELECT * FROM t WHERE name = '{$_POST['name']}'");`],
    ["$_REQUEST", `$wpdb->get_row("SELECT * FROM t WHERE id = " . $_REQUEST['id']);`],
    ["$_COOKIE", `$wpdb->query("DELETE FROM t WHERE token = '" . $_COOKIE['t'] . "'");`],
    ["bare interpolation", `$wpdb->get_var("SELECT COUNT(*) FROM t WHERE id = $_GET[id]");`],
  ])("flags request input via %s as high", (_label, code) => {
    const result = findings(code);
    expect(result).toHaveLength(1);
    expect(result[0]?.severity).toBe("high");
  });

  it("flags a one-hop tainted variable as high", () => {
    const result = findings(`$id = $_GET['id'];\n$wpdb->get_results("SELECT * FROM t WHERE id = $id");`);
    expect(result).toHaveLength(1);
    expect(result[0]?.severity).toBe("high");
    expect(result[0]?.line).toBe(2);
  });

  it("flags a one-hop tainted SQL variable as high", () => {
    const result = findings(`$sql = "SELECT * FROM t WHERE id = " . $_POST['id'];\n$wpdb->query($sql);`);
    expect(result).toHaveLength(1);
    expect(result[0]?.severity).toBe("high");
    expect(result[0]?.snippet).toContain("$wpdb->query($sql)");
  });

  it("flags other variables or concatenation without prepare() as medium", () => {
    const code = `$wpdb->get_results("SELECT * FROM t WHERE status = '$status'");
$wpdb->get_col('SELECT id FROM t WHERE type = ' . $type);
$wpdb->query($sql);
$wpdb->get_var(sprintf("SELECT COUNT(*) FROM t WHERE id = %d", $id));`;
    const result = findings(code);
    expect(result.map((item) => [item.line, item.severity])).toEqual([
      [1, "medium"],
      [2, "medium"],
      [3, "medium"],
      [4, "medium"],
    ]);
    expect(result[0]?.title).toBe("$wpdb->get_results() builds SQL without prepare()");
    expect(result[0]?.lessonUrl).toBe(WPDB_PREPARE_LESSON_URL);
  });

  it("does not flag prepare()-wrapped calls, even with request input", () => {
    const code = `$wpdb->get_results($wpdb->prepare("SELECT * FROM t WHERE id = %d", $_GET['id']));
$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->prefix}t WHERE name = %s", $name ) );`;
    expect(findings(code)).toHaveLength(0);
  });

  it("does not flag a variable assigned from $wpdb->prepare()", () => {
    const code = `$sql = $wpdb->prepare("SELECT * FROM t WHERE id = %d AND name = %s", $_GET['id'], $_POST['name']);
$rows = $wpdb->get_results($sql);`;
    expect(findings(code)).toHaveLength(0);
  });

  it("flags a variable reassigned after prepare()", () => {
    const code = `$sql = $wpdb->prepare("SELECT * FROM t WHERE id = %d", $id);
$sql = "SELECT * FROM t WHERE id = " . $_GET['id'];
$wpdb->query($sql);`;
    const result = findings(code);
    expect(result).toHaveLength(1);
    expect(result[0]?.severity).toBe("high");
    expect(result[0]?.line).toBe(3);
  });

  it("does not flag constant string literals or $wpdb table properties", () => {
    const code = `$wpdb->query('TRUNCATE TABLE wp_cache');
$wpdb->get_results("SELECT * FROM wp_posts WHERE post_status = 'publish'");
$wpdb->get_var("SELECT COUNT(*) FROM {$wpdb->prefix}options");
$wpdb->get_col("SELECT ID FROM " . $wpdb->posts . " LIMIT 10");
$wpdb->get_row('SELECT * FROM a' . ' LIMIT 1');`;
    expect(findings(code)).toHaveLength(0);
  });

  it("ignores matches in comments and strings, and other wpdb methods", () => {
    const code = `// $wpdb->query("DELETE FROM t WHERE id = " . $_GET['id']);
$help = '$wpdb->query($_GET["sql"])';
$wpdb->insert('t', ['name' => $_POST['name']]);
$wpdb->prepare("SELECT %d", $_GET['id']);`;
    expect(findings(code)).toHaveLength(0);
  });

  it("is case-insensitive for method names", () => {
    const result = findings(`$wpdb->Get_Results("SELECT * FROM t WHERE id = " . $_GET['id']);`);
    expect(result).toHaveLength(1);
    expect(result[0]?.title).toBe("$wpdb->get_results() uses request input without prepare()");
  });

  it("does not affect the command-injection rule", () => {
    const result = findings(`exec($_GET['cmd']);\n$wpdb->query("SELECT 1 WHERE x = " . $_GET['x']);`);
    expect(result.map((item) => item.ruleId)).toEqual(["command-injection", "wpdb-prepare"]);
  });
});
