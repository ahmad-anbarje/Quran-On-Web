/** What the email says about a report: no address it came from, and no screenshots, only their count. */
function summary(id, report, shots) {
    const details = [
        report.appVersion && `v${report.appVersion}`,
        report.android && `Android ${report.android}`,
        report.device,
        report.browser,
        report.language,
        report.page && `page ${report.page}`,
    ].filter(Boolean).join(' · ');
    return {
        id, kind: report.kind, severity: report.severity, source: report.source,
        message: report.message, email: report.email, details, shots,
    };
}

/** Tells the email Worker of each new report, at most [perDay] a day; never holds up the reply to the sender. */
function notifier(url, perDay, send = fetch) {
    let day = -1;
    let sent = 0;
    return (id, report, shots) => {
        if (!url) return;
        const today = Math.floor(Date.now() / 86400_000);
        if (today !== day) { day = today; sent = 0; }
        if (sent >= perDay) return;
        sent++;
        send(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(summary(id, report, shots)),
            signal: AbortSignal.timeout(10_000),
        }).then((res) => {
            if (!res.ok) console.error(`feedback mail: HTTP ${res.status}`);
        }).catch((err) => console.error(`feedback mail: ${err.message}`));
    };
}

module.exports = { notifier, summary };
