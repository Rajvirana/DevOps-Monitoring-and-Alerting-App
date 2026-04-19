/**
 * @param {object} config - from alerts.json
 * @param {{ alerts: object[], snapshot: object }} payload
 */
export async function dispatchAlertNotifications(config, payload) {
  const env = process.env;
  const generic =
    env.ALERT_WEBHOOK_URL ||
    (typeof config.webhookUrl === "string" ? config.webhookUrl : "");
  const slack =
    env.SLACK_WEBHOOK_URL ||
    (typeof config.slackWebhookUrl === "string" ? config.slackWebhookUrl : "");
  const discord =
    env.DISCORD_WEBHOOK_URL ||
    (typeof config.discordWebhookUrl === "string"
      ? config.discordWebhookUrl
      : "");

  const tasks = [];
  if (generic) tasks.push(notifyGenericWebhook(generic, payload));
  if (slack) tasks.push(notifySlack(slack, payload));
  if (discord) tasks.push(notifyDiscord(discord, payload));
  await Promise.allSettled(tasks);
}

export async function notifyGenericWebhook(webhookUrl, payload) {
  if (!webhookUrl || typeof webhookUrl !== "string") return;
  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    // best-effort
  }
}

/**
 * Slack Incoming Webhook: https://api.slack.com/messaging/webhooks
 * @param {string} webhookUrl
 * @param {{ alerts: object[], snapshot: object }} payload
 */
export async function notifySlack(webhookUrl, payload) {
  if (!webhookUrl || typeof webhookUrl !== "string") return;
  const text = formatSlackMessage(payload);
  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        blocks: slackBlocks(payload),
      }),
    });
  } catch {
    // best-effort
  }
}

function formatSlackMessage({ alerts, snapshot }) {
  const host = snapshot?.hostname ?? "unknown";
  const lines = alerts.map(
    (a) =>
      `• *[${a.severity}]* ${a.message} — \`${a.metric}\` = ${a.value} (${a.operator} ${a.threshold})`,
  );
  return `*DevOps Monitor* · ${host}\n${lines.join("\n")}`;
}

function slackBlocks({ alerts, snapshot }) {
  const host = snapshot?.hostname ?? "unknown";
  return [
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*DevOps Monitor* · \`${host}\``,
      },
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: alerts
          .map(
            (a) =>
              `• *${a.severity}* ${a.message}\n  \`${a.metric}\` = ${a.value} (${a.operator} ${a.threshold})`,
          )
          .join("\n\n"),
      },
    },
  ];
}

/**
 * Discord webhook accepts JSON with "content" or "embeds".
 * @param {string} webhookUrl
 * @param {{ alerts: object[], snapshot: object }} payload
 */
export async function notifyDiscord(webhookUrl, payload) {
  if (!webhookUrl || typeof webhookUrl !== "string") return;
  const { alerts, snapshot } = payload;
  const host = snapshot?.hostname ?? "unknown";
  const body = {
    content: `**DevOps Monitor** · ${host}`,
    embeds: [
      {
        title: "Alerts",
        color: alerts.some((a) => a.severity === "critical") ? 0xe11d48 : 0xf59e0b,
        fields: alerts.map((a) => ({
          name: `${a.severity}`,
          value: `${a.message}\n\`${a.metric}\` = ${a.value} (${a.operator} ${a.threshold})`,
          inline: false,
        })),
        timestamp: new Date(alerts[0]?.ts ?? Date.now()).toISOString(),
      },
    ],
  };
  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    // best-effort
  }
}
