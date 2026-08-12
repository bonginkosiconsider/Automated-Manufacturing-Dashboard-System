const db = require('./database');

class AiAssistantEngine {
  processQuery(rawQuery) {
    const query = (rawQuery || '').toLowerCase().trim();
    const data = db.read();
    const oeeSummary = db.getOeeSummary();
    const downtimeRecords = data.downtime_records || [];
    const qualityRecords = data.quality_records || [];
    const machines = data.machines || [];

    if (!query) {
      return 'Please ask a question about OEE, downtime, jobs, machines, or quality.';
    }

    const hasOeeIntent = /oee|efficien|performance|productivity|target/.test(query);
    const hasDowntimeIntent = /downtime|stop|stopped|breakdown|halt|offline|shutdown|maintenance|log/.test(query);
    const hasJobIntent = /job|schedule|order|priority|deadline/.test(query);
    const hasMachineIntent = /machine|status|running|idle|maintenance/.test(query);
    const hasQualityIntent = /quality|defect|reject|scrap/.test(query);
    const hasAnalysisIntent = /analy[sz]e|analysis|insight|recommend|action|what should|what do|next|bottleneck|problem|issue|improve|do the thing/.test(query);

    if (hasAnalysisIntent) {
      return this.formatAnalysisAnswer(db.getAnalysisSummary());
    }

    if (hasOeeIntent) {
      return `Current System **OEE is ${oeeSummary.oee}%**.\n\n` +
        `- **Availability:** ${oeeSummary.availability}%\n` +
        `- **Performance:** ${oeeSummary.performance}%\n` +
        `- **Quality Rate:** ${oeeSummary.quality}%\n\n` +
        `Total Units Produced: **${oeeSummary.produced}** / Target: **${oeeSummary.target}**.`;
    }

    if (hasDowntimeIntent) {
      const logs = downtimeRecords;
      if (logs.length === 0) return 'No downtime logs reported for the current period.';

      let response = `Found **${logs.length} downtime record(s)**:\n`;
      logs.forEach((log) => {
        response += `- Machine **${log.machine_id}**: ${log.duration_minutes} mins due to "${log.reason}" (${log.category}).\n`;
      });
      return response;
    }

    if (hasJobIntent) {
      const jobs = data.jobs || [];
      let response = `There are currently **${jobs.length} job(s)** registered:\n`;
      jobs.forEach((job) => {
        response += `- **${job.name}** (${job.customer}): Priority ${job.priority}, Due: ${job.deadline}, Status: ${job.status}.\n`;
      });
      return response;
    }

    if (hasMachineIntent) {
      if (machines.length === 0) return 'No machine records are available yet.';

      let response = 'Machine operational status:\n';
      machines.forEach((machine) => {
        response += `- **${machine.name}** (${machine.line}): Status = **${machine.status}**, Efficiency = ${machine.efficiency}%.\n`;
      });
      return response;
    }

    if (hasQualityIntent) {
      if (qualityRecords.length === 0) return 'No quality records are available yet.';

      let response = `Found **${qualityRecords.length} quality record(s)**:\n`;
      qualityRecords.forEach((record) => {
        response += `- Machine **${record.machine_id}**: ${record.defective_units} defective units, Type: ${record.defect_type}, Severity: ${record.severity}.\n`;
      });
      return response;
    }

    return 'I can help with **OEE**, **downtime**, **jobs**, **machine status**, and **quality**. Try asking: "What is our current OEE?" or "Show downtime logs".';
  }

  formatAnalysisAnswer(analysis) {
    const weakestFactor = analysis.weakestFactor || {};
    const topDowntime = analysis.downtime?.topReason;
    const topDefect = analysis.quality?.topDefectType;
    const bottleneck = analysis.scheduling?.bottleneckMachine;
    const recommendations = Array.isArray(analysis.recommendations) ? analysis.recommendations : [];

    let response = `Data analysis summary:\n\n` +
      `- OEE: ${analysis.oee?.oee ?? 0}%\n` +
      `- Weakest OEE factor: ${weakestFactor.label || 'N/A'} (${weakestFactor.value ?? 0}%)\n` +
      `- Production variance: ${analysis.production?.variance ?? 0} units\n` +
      `- Top downtime cause: ${topDowntime ? `${topDowntime.reason} (${topDowntime.minutes} mins)` : 'None'}\n` +
      `- Top defect type: ${topDefect ? `${topDefect.type} (${topDefect.units} units)` : 'None'}\n` +
      `- Scheduling bottleneck: ${bottleneck ? `${bottleneck.machineId} (${bottleneck.minutes} mins)` : 'None'}\n\n` +
      `Recommended next actions:\n`;

    recommendations.forEach((item, index) => {
      response += `${index + 1}. [${item.priority}] ${item.title}: ${item.detail}\n`;
    });

    return response;
  }
}

module.exports = new AiAssistantEngine();
