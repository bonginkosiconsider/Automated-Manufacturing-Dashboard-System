const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'data.json');

const emptyData = {
  machines: [],
  production_records: [],
  downtime_records: [],
  quality_records: [],
  jobs: [],
  operations: [],
  alerts: [],
  shifts: [],
  products: []
};

function createEmptyData() {
  return JSON.parse(JSON.stringify(emptyData));
}

function normalizeKey(key) {
  return String(key || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .trim();
}

function getValue(row, aliases) {
  const normalizedRow = Object.entries(row || {}).reduce((acc, [key, value]) => {
    acc[normalizeKey(key)] = value;
    return acc;
  }, {});

  for (const alias of aliases) {
    const normalizedAlias = normalizeKey(alias);
    if (Object.prototype.hasOwnProperty.call(normalizedRow, normalizedAlias)) {
      return normalizedRow[normalizedAlias];
    }
  }

  return undefined;
}

function parseNumeric(value) {
  if (value === null || value === undefined || value === '') return 0;
  const stringValue = String(value).replace(/,/g, '').trim();
  const parsed = Number(stringValue);
  return Number.isFinite(parsed) ? parsed : 0;
}

function roundOne(value) {
  return parseFloat((Number(value) || 0).toFixed(1));
}

function sortByName(a, b) {
  return String(a.name || a.label || a.date || '').localeCompare(String(b.name || b.label || b.date || ''));
}

function parseDate(value) {
  if (typeof value === 'number' && value > 20000 && value < 80000) {
    const excelEpoch = Date.UTC(1899, 11, 30);
    const date = new Date(excelEpoch + value * 24 * 60 * 60 * 1000);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDate(date) {
  return date ? date.toISOString().slice(0, 10) : null;
}

function buildRecommendation(priority, area, title, detail) {
  return { priority, area, title, detail };
}

function buildOeeMetrics(values) {
  const produced = values.produced || 0;
  const target = values.target || 0;
  const plannedTime = values.plannedTime || 0;
  const operatingTime = values.operatingTime || 0;
  const defectiveUnits = values.defectiveUnits || 0;

  const performance = target > 0 ? (produced / target) * 100 : 0;
  const availability = plannedTime > 0 ? (operatingTime / plannedTime) * 100 : 0;
  const quality = produced > 0 ? Math.max(0, ((produced - defectiveUnits) / produced) * 100) : 0;
  const oee = (availability / 100) * (performance / 100) * (quality / 100) * 100;

  return {
    oee: roundOne(oee),
    availability: roundOne(availability),
    performance: roundOne(performance),
    quality: roundOne(quality),
    produced,
    target,
    plannedTime,
    operatingTime,
    defectiveUnits
  };
}

class Database {
  constructor() {
    this.init();
  }

  init() {
    if (!fs.existsSync(DB_PATH)) {
      this.save(createEmptyData());
    }
  }

  read() {
    try {
      const raw = fs.readFileSync(DB_PATH, 'utf-8');
      return JSON.parse(raw);
    } catch (err) {
      return createEmptyData();
    }
  }

  save(data) {
    try {
      fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2), 'utf-8');
      return true;
    } catch (err) {
      return false;
    }
  }

  reset() {
    const empty = createEmptyData();
    this.save(empty);
    return this.read();
  }

  getOeeSummary() {
    const db = this.read();
    const productionRecords = db.production_records || [];
    const qualityRecords = db.quality_records || [];

    let totalProduced = 0;
    let totalTarget = 0;
    let totalPlannedTime = 0;
    let totalOperatingTime = 0;
    let totalDefectiveUnits = 0;
    let totalProducedUnits = 0;

    productionRecords.forEach((record) => {
      const produced = parseNumeric(record.units_produced ?? record.units);
      const target = parseNumeric(record.target);
      const plannedTime = parseNumeric(record.planned_time ?? record.plannedTime);
      const operatingTime = parseNumeric(record.actual_operating_time ?? record.actualOperatingTime);

      totalProduced += produced;
      totalTarget += target;
      totalPlannedTime += plannedTime;
      totalOperatingTime += operatingTime;
      totalProducedUnits += produced;
    });

    qualityRecords.forEach((record) => {
      const defective = parseNumeric(record.defective_units);
      totalDefectiveUnits += defective;
    });

    return buildOeeMetrics({
      produced: totalProduced,
      target: totalTarget,
      plannedTime: totalPlannedTime,
      operatingTime: totalOperatingTime,
      defectiveUnits: totalDefectiveUnits
    });
  }

  getProductionTrend() {
    const db = this.read();
    const byDate = {};

    (db.production_records || []).forEach((record) => {
      const date = String(record.date || 'N/A');
      if (!byDate[date]) {
        byDate[date] = {
          date,
          produced: 0,
          target: 0
        };
      }

      byDate[date].produced += parseNumeric(record.units_produced ?? record.units);
      byDate[date].target += parseNumeric(record.target);
    });

    return Object.values(byDate)
      .map((entry) => ({
        ...entry,
        variance: entry.produced - entry.target,
        performance: entry.target > 0 ? roundOne((entry.produced / entry.target) * 100) : 0
      }))
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  }

  getOeeByMachine() {
    const db = this.read();
    const machineLookup = {};
    const totals = {};

    (db.machines || []).forEach((machine) => {
      machineLookup[machine.id] = machine;
      totals[machine.id] = {
        machine_id: machine.id,
        machine_name: machine.name || machine.id,
        produced: 0,
        target: 0,
        plannedTime: 0,
        operatingTime: 0,
        defectiveUnits: 0
      };
    });

    (db.production_records || []).forEach((record) => {
      const machineId = record.machine_id || 'Unassigned';
      if (!totals[machineId]) {
        totals[machineId] = {
          machine_id: machineId,
          machine_name: machineLookup[machineId]?.name || machineId,
          produced: 0,
          target: 0,
          plannedTime: 0,
          operatingTime: 0,
          defectiveUnits: 0
        };
      }

      totals[machineId].produced += parseNumeric(record.units_produced ?? record.units);
      totals[machineId].target += parseNumeric(record.target);
      totals[machineId].plannedTime += parseNumeric(record.planned_time ?? record.plannedTime);
      totals[machineId].operatingTime += parseNumeric(record.actual_operating_time ?? record.actualOperatingTime);
    });

    (db.quality_records || []).forEach((record) => {
      const machineId = record.machine_id || 'Unassigned';
      if (!totals[machineId]) {
        totals[machineId] = {
          machine_id: machineId,
          machine_name: machineLookup[machineId]?.name || machineId,
          produced: 0,
          target: 0,
          plannedTime: 0,
          operatingTime: 0,
          defectiveUnits: 0
        };
      }

      totals[machineId].defectiveUnits += parseNumeric(record.defective_units);
    });

    return Object.values(totals)
      .map((machine) => ({
        machine_id: machine.machine_id,
        machine_name: machine.machine_name,
        ...buildOeeMetrics(machine)
      }))
      .sort((a, b) => String(a.machine_id).localeCompare(String(b.machine_id)));
  }

  getDowntimeSummary() {
    const db = this.read();
    const reasonTotals = {};
    let totalMinutes = 0;

    (db.downtime_records || []).forEach((record) => {
      const reason = record.reason || record.category || 'Uncategorized';
      const minutes = parseNumeric(record.duration_minutes);
      reasonTotals[reason] = (reasonTotals[reason] || 0) + minutes;
      totalMinutes += minutes;
    });

    const reasons = Object.entries(reasonTotals)
      .map(([reason, minutes]) => ({
        reason,
        minutes,
        percentage: totalMinutes > 0 ? roundOne((minutes / totalMinutes) * 100) : 0
      }))
      .sort((a, b) => b.minutes - a.minutes);

    return {
      totalMinutes,
      recordCount: (db.downtime_records || []).length,
      topReason: reasons[0]?.reason || 'None',
      reasons
    };
  }

  getQualitySummary() {
    const db = this.read();
    const defectTotals = {};
    const severityTotals = {};
    let totalDefectiveUnits = 0;

    (db.quality_records || []).forEach((record) => {
      const defectType = record.defect_type || 'Uncategorized';
      const severity = record.severity || 'Unknown';
      const defectiveUnits = parseNumeric(record.defective_units);

      defectTotals[defectType] = (defectTotals[defectType] || 0) + defectiveUnits;
      severityTotals[severity] = (severityTotals[severity] || 0) + defectiveUnits;
      totalDefectiveUnits += defectiveUnits;
    });

    const defectTypes = Object.entries(defectTotals)
      .map(([type, units]) => ({
        type,
        units,
        percentage: totalDefectiveUnits > 0 ? roundOne((units / totalDefectiveUnits) * 100) : 0
      }))
      .sort((a, b) => b.units - a.units);

    const severities = Object.entries(severityTotals)
      .map(([severity, units]) => ({ severity, units }))
      .sort(sortByName);

    return {
      totalDefectiveUnits,
      recordCount: (db.quality_records || []).length,
      topDefectType: defectTypes[0]?.type || 'None',
      defectTypes,
      severities
    };
  }

  getDataCounts() {
    const db = this.read();

    return Object.keys(emptyData).reduce((counts, key) => {
      counts[key] = Array.isArray(db[key]) ? db[key].length : 0;
      return counts;
    }, {});
  }

  getAnalysisSummary() {
    const db = this.read();
    const productionRecords = db.production_records || [];
    const downtimeRecords = db.downtime_records || [];
    const qualityRecords = db.quality_records || [];
    const jobs = db.jobs || [];
    const operations = db.operations || [];
    const counts = this.getDataCounts();
    const totalStoredRecords = Object.values(counts).reduce((sum, count) => sum + count, 0);
    const oee = this.getOeeSummary();
    const productionTrend = this.getProductionTrend();
    const oeeByMachine = this.getOeeByMachine();
    const downtimeSummary = this.getDowntimeSummary();
    const qualitySummary = this.getQualitySummary();
    const recommendations = [];

    const datedRecords = [...productionRecords, ...downtimeRecords, ...qualityRecords]
      .map((record) => parseDate(record.date))
      .filter(Boolean)
      .sort((a, b) => a - b);

    const factors = [
      { key: 'availability', label: 'Availability', value: oee.availability },
      { key: 'performance', label: 'Performance', value: oee.performance },
      { key: 'quality', label: 'Quality', value: oee.quality }
    ].sort((a, b) => a.value - b.value);

    const machinesWithActivity = oeeByMachine.filter((machine) => (
      machine.produced > 0 ||
      machine.target > 0 ||
      machine.plannedTime > 0 ||
      machine.operatingTime > 0 ||
      machine.defectiveUnits > 0
    ));
    const worstMachine = [...machinesWithActivity].sort((a, b) => a.oee - b.oee)[0] || null;
    const bestMachine = [...machinesWithActivity].sort((a, b) => b.oee - a.oee)[0] || null;
    const underTargetDays = productionTrend.filter((entry) => entry.variance < 0);
    const productionVariance = (oee.produced || 0) - (oee.target || 0);
    const totalOperationMinutes = operations.reduce((sum, operation) => sum + parseNumeric(operation.duration), 0);
    const workloadByMachine = {};

    operations.forEach((operation) => {
      const machineId = operation.machine_id || 'Unassigned';
      workloadByMachine[machineId] = (workloadByMachine[machineId] || 0) + parseNumeric(operation.duration);
    });

    const machineWorkload = Object.entries(workloadByMachine)
      .map(([machineId, minutes]) => ({ machineId, minutes }))
      .sort((a, b) => b.minutes - a.minutes);

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const overdueJobs = jobs.filter((job) => {
      const deadline = parseDate(job.deadline);
      const status = String(job.status || '').toLowerCase();
      return deadline && deadline < today && !/complete|closed|done|finished/.test(status);
    });

    if (productionRecords.length === 0) {
      recommendations.push(buildRecommendation(
        'High',
        'Data',
        'Upload production records',
        'Production output, targets, planned time, and operating time are needed before OEE can be trusted.'
      ));
    }

    if (oee.oee > 0 && oee.oee < 85) {
      const weakestFactor = factors[0];
      recommendations.push(buildRecommendation(
        'High',
        'OEE',
        `Improve ${weakestFactor.label.toLowerCase()}`,
        `${weakestFactor.label} is the weakest OEE factor at ${weakestFactor.value}%. Start improvement work here first.`
      ));
    }

    if (downtimeSummary.totalMinutes > 0 && downtimeSummary.reasons[0]) {
      recommendations.push(buildRecommendation(
        'High',
        'Downtime',
        `Reduce ${downtimeSummary.reasons[0].reason}`,
        `${downtimeSummary.reasons[0].reason} contributes ${downtimeSummary.reasons[0].minutes} minutes of downtime (${downtimeSummary.reasons[0].percentage}%).`
      ));
    }

    if (qualitySummary.totalDefectiveUnits > 0 && qualitySummary.defectTypes[0]) {
      recommendations.push(buildRecommendation(
        'Medium',
        'Quality',
        `Investigate ${qualitySummary.defectTypes[0].type}`,
        `${qualitySummary.defectTypes[0].type} is the largest defect category with ${qualitySummary.defectTypes[0].units} defective units.`
      ));
    }

    if (worstMachine && worstMachine.oee > 0) {
      recommendations.push(buildRecommendation(
        'Medium',
        'Machine',
        `Check ${worstMachine.machine_name}`,
        `${worstMachine.machine_name} has the lowest machine OEE at ${worstMachine.oee}%. Compare its downtime, defects, and operating time against the best performer.`
      ));
    }

    if (machineWorkload[0]) {
      recommendations.push(buildRecommendation(
        'Medium',
        'Scheduling',
        `Balance workload on ${machineWorkload[0].machineId}`,
        `${machineWorkload[0].machineId} carries ${machineWorkload[0].minutes} minutes of scheduled work. Use SPT or EDD sequencing to test alternatives.`
      ));
    }

    if (overdueJobs.length > 0) {
      recommendations.push(buildRecommendation(
        'High',
        'Jobs',
        'Reschedule overdue jobs',
        `${overdueJobs.length} queued job(s) are past deadline. Run the scheduler using Earliest Due Date and review the dispatch queue.`
      ));
    }

    if (recommendations.length === 0) {
      recommendations.push(buildRecommendation(
        'Low',
        'Operations',
        'Keep monitoring current performance',
        'No major issue is visible from the current dataset. Continue importing daily records to improve trend accuracy.'
      ));
    }

    return {
      generatedAt: new Date().toISOString(),
      dataHealth: {
        counts,
        totalRecords: totalStoredRecords,
        dateRange: {
          start: formatDate(datedRecords[0]),
          end: formatDate(datedRecords[datedRecords.length - 1])
        },
        hasProductionData: productionRecords.length > 0,
        hasDowntimeData: downtimeRecords.length > 0,
        hasQualityData: qualityRecords.length > 0,
        hasSchedulingData: jobs.length > 0 && operations.length > 0
      },
      oee,
      weakestFactor: factors[0],
      production: {
        produced: oee.produced,
        target: oee.target,
        variance: productionVariance,
        underTargetDayCount: underTargetDays.length,
        underTargetDays: underTargetDays.slice(0, 5)
      },
      downtime: {
        totalMinutes: downtimeSummary.totalMinutes,
        recordCount: downtimeSummary.recordCount,
        topReason: downtimeSummary.reasons[0] || null,
        reasons: downtimeSummary.reasons.slice(0, 5)
      },
      quality: {
        totalDefectiveUnits: qualitySummary.totalDefectiveUnits,
        recordCount: qualitySummary.recordCount,
        topDefectType: qualitySummary.defectTypes[0] || null,
        defectTypes: qualitySummary.defectTypes.slice(0, 5)
      },
      machines: {
        best: bestMachine,
        worst: worstMachine,
        byOee: machinesWithActivity.sort((a, b) => a.oee - b.oee).slice(0, 5)
      },
      scheduling: {
        jobCount: jobs.length,
        operationCount: operations.length,
        totalOperationMinutes,
        bottleneckMachine: machineWorkload[0] || null,
        workloadByMachine: machineWorkload,
        overdueJobCount: overdueJobs.length
      },
      recommendations: recommendations.slice(0, 6)
    };
  }

  saveSchedule(updatedOperations) {
    const db = this.read();
    db.operations = updatedOperations;
    return this.save(db);
  }

  importRecords(rows) {
    const currentData = this.read();
    const nextData = {
      machines: [...(currentData.machines || [])],
      production_records: [...(currentData.production_records || [])],
      downtime_records: [...(currentData.downtime_records || [])],
      quality_records: [...(currentData.quality_records || [])],
      jobs: [...(currentData.jobs || [])],
      operations: [...(currentData.operations || [])],
      alerts: [...(currentData.alerts || [])],
      shifts: [...(currentData.shifts || [])],
      products: [...(currentData.products || [])]
    };

    (Array.isArray(rows) ? rows : []).forEach((row) => {
      const machineId = getValue(row, ['machine_id', 'machineid', 'machine', 'machinenumber', 'equipmentid', 'resource', 'resourceid', 'work_center', 'workcenter', 'workstation']) || null;
      const machineName = getValue(row, ['machine_name', 'machinename', 'machine', 'equipmentname', 'resource', 'work_center', 'workcenter', 'workstation']) || machineId || 'Imported Machine';
      const dateValue = getValue(row, ['date', 'datetime', 'timestamp']) || 'N/A';
      const unitsProduced = getValue(row, ['units_produced', 'unitsproduced', 'units', 'produced', 'quantity', 'qty', 'actual_output', 'actualoutput', 'output', 'good_units', 'goodunits', 'good_count', 'goodcount', 'total_produced', 'totalproduced', 'completed_quantity', 'completedquantity', 'actual_quantity', 'actualquantity', 'actual_output_qty', 'actualoutputqty', 'actual_qty', 'actualqty', 'good_qty', 'goodqty']);
      const targetValue = getValue(row, ['target', 'targetquantity', 'goal', 'planned_output', 'plannedoutput', 'planned_quantity', 'plannedquantity', 'scheduled_quantity', 'scheduledquantity', 'standard_output', 'standardoutput', 'planned_output_qty', 'plannedoutputqty', 'plan_qty', 'planquantity', 'target_qty', 'targetqty']);
      const cycleTimeValue = getValue(row, ['cycle_time', 'cycletime', 'cycle', 'ideal_cycle_time', 'idealcycletime', 'standard_cycle_time', 'standardcycletime']);
      const plannedTimeValue = getValue(row, ['planned_time', 'plannedtime', 'plannedminutes', 'plannedduration', 'planned_production_time', 'plannedproductiontime', 'scheduled_time', 'scheduledtime', 'shift_minutes', 'shiftminutes', 'available_time', 'availabletime', 'planned_runtime', 'plannedruntime']);
      const actualOperatingTimeValue = getValue(row, ['actual_operating_time', 'actualoperatingtime', 'operatingtime', 'run_time', 'runtime', 'run_minutes', 'runminutes', 'operating_minutes', 'operatingminutes', 'uptime', 'actual_runtime', 'actualruntime', 'run_time_mins', 'runtimemins', 'operating_time', 'operatingtime', 'active_time', 'activetime']);
      const jobIdValue = getValue(row, ['job_id', 'jobid', 'order_id', 'orderid', 'work_order', 'workorder']);
      const jobNameValue = getValue(row, ['job_name', 'jobname', 'order_name', 'ordername', 'product', 'part']);
      const customerValue = getValue(row, ['customer', 'client']);
      const priorityValue = getValue(row, ['priority', 'job_priority', 'jobpriority']);
      const deadlineValue = getValue(row, ['deadline', 'due_date', 'duedate', 'due']);
      const statusValue = getValue(row, ['status', 'job_status', 'jobstatus']);
      const quantityValue = getValue(row, ['quantity', 'order_quantity', 'orderquantity', 'qty_required']);
      const operationIdValue = getValue(row, ['operation_id', 'operationid', 'operation', 'op_id', 'opid']);
      const operationDurationValue = getValue(row, ['operation_duration', 'operationduration', 'processing_time', 'processingtime', 'processing_time_hrs', 'processingtimehrs', 'processing_time_hours', 'processingtimehours', 'runtime_minutes', 'duration_required', 'processing_time_hours_hrs', 'processingtimehourshrs', 'processing_time_hr', 'processingtimehr', 'process_time', 'processtime']);
      const sequenceValue = getValue(row, ['sequence', 'operation_sequence', 'operationsequence', 'seq']);
      const downtimeDuration = getValue(row, ['duration_minutes', 'durationminutes', 'downtime', 'duration', 'downtimeminutes', 'minutes_lost', 'minuteslost', 'lost_minutes', 'lostminutes', 'minutes_lost_min', 'minuteslostmin', 'downtime_minutes', 'downtimeminutes', 'lost_time', 'losttime']);
      const downtimeReason = getValue(row, ['reason', 'downtimereason', 'reasoncode']);
      const downtimeCategory = getValue(row, ['category', 'type']);
      const defectiveUnits = getValue(row, ['defective_units', 'defectiveunits', 'defects', 'defective', 'rejects', 'reject_units', 'rejectunits', 'scrap', 'scrap_units', 'scrapunits', 'rework', 'ng', 'reject_qty', 'rejectqty', 'defect_qty', 'defectqty', 'reject_count', 'rejectcount']);
      const defectType = getValue(row, ['defect_type', 'defecttype', 'defect']);
      const severityValue = getValue(row, ['severity', 'defectseverity']);

      const hasProductionKeys = unitsProduced !== undefined || targetValue !== undefined || cycleTimeValue !== undefined || plannedTimeValue !== undefined || actualOperatingTimeValue !== undefined;
      const hasJobKeys = jobIdValue !== undefined || jobNameValue !== undefined || customerValue !== undefined || priorityValue !== undefined || deadlineValue !== undefined || statusValue !== undefined || quantityValue !== undefined;
      const hasOperationKeys = operationIdValue !== undefined || operationDurationValue !== undefined || sequenceValue !== undefined;
      const hasDowntimeKeys = downtimeDuration !== undefined || downtimeReason !== undefined || downtimeCategory !== undefined;
      const hasQualityKeys = defectiveUnits !== undefined || defectType !== undefined || severityValue !== undefined;
      const resolvedMachineId = machineId || ((hasProductionKeys || hasOperationKeys || hasDowntimeKeys || hasQualityKeys) ? 'M1' : null);
      const resolvedMachineName = machineId ? machineName : 'Imported Work Center';

      if (resolvedMachineId && !nextData.machines.some((machine) => String(machine.id) === String(resolvedMachineId) || machine.name === resolvedMachineName)) {
        nextData.machines.push({
          id: resolvedMachineId,
          name: resolvedMachineName,
          line: 'Imported',
          status: 'Unknown',
          efficiency: 0
        });
      }

      if (hasProductionKeys || hasJobKeys || hasOperationKeys) {
        const generatedJobId = `J${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        const jobId = jobIdValue || generatedJobId;
        const jobName = jobNameValue || `${machineName || machineId || 'Imported Job'} import`;

        if (!nextData.jobs.some((job) => String(job.id) === String(jobId))) {
          nextData.jobs.push({
            id: jobId,
            name: jobName,
            customer: customerValue || 'Imported',
            priority: parseNumeric(priorityValue) || 1,
            deadline: deadlineValue || dateValue,
            status: statusValue || 'Queued',
            quantity: parseNumeric(quantityValue)
          });
        }
      }

      if (hasProductionKeys) {
        nextData.production_records.push({
          id: `P${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          date: dateValue,
          machine_id: resolvedMachineId || 'M1',
          units_produced: parseNumeric(unitsProduced),
          target: parseNumeric(targetValue),
          cycle_time: parseNumeric(cycleTimeValue),
          planned_time: parseNumeric(plannedTimeValue),
          actual_operating_time: parseNumeric(actualOperatingTimeValue)
        });
      }

      if (hasProductionKeys || hasOperationKeys || hasJobKeys) {
        const jobId = jobIdValue || nextData.jobs[nextData.jobs.length - 1].id;
        const duration = parseNumeric(operationDurationValue)
          || parseNumeric(plannedTimeValue)
          || parseNumeric(actualOperatingTimeValue)
          || (parseNumeric(unitsProduced) * parseNumeric(cycleTimeValue))
          || 60;
        nextData.operations.push({
          id: operationIdValue || `O${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          job_id: jobId,
          machine_id: resolvedMachineId || 'M1',
          duration: Math.max(10, duration),
          sequence: parseNumeric(sequenceValue) || 1,
          start_time: null,
          end_time: null
        });
      }

      if (hasDowntimeKeys) {
        nextData.downtime_records.push({
          id: `D${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          date: dateValue,
          machine_id: resolvedMachineId || 'M1',
          duration_minutes: parseNumeric(downtimeDuration),
          reason: downtimeReason || 'Imported',
          category: downtimeCategory || 'Imported'
        });

        nextData.alerts.push({
          id: `A${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          title: 'Downtime imported',
          message: `${downtimeReason || 'Imported downtime'} on ${machineName || machineId || 'Imported Machine'}`,
          severity: 'warning',
          timestamp: dateValue
        });
      }

      if (hasQualityKeys) {
        nextData.quality_records.push({
          id: `Q${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          date: dateValue,
          machine_id: resolvedMachineId || 'M1',
          defective_units: parseNumeric(defectiveUnits),
          defect_type: defectType || 'Imported',
          severity: severityValue || 'Medium'
        });

        nextData.alerts.push({
          id: `A${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          title: 'Quality issue imported',
          message: `${parseNumeric(defectiveUnits)} defective units reported on ${machineName || machineId || 'Imported Machine'}`,
          severity: 'danger',
          timestamp: dateValue
        });
      }
    });

    const payload = { ...nextData };
    this.save(payload);
    return this.read();
  }
}

module.exports = new Database();
