# Automated-Manufacturing-Dashboard-System
An automated data pipeline and analytics dashboard for tracking manufacturing KPIs like OEE, downtime, and production efficiency using Excel
# Automated Manufacturing Dashboard System

An automated data pipeline and analytics dashboard designed to extract, transform, and visualize manufacturing production records, key performance indicators (KPIs), and downtime metrics.

## 📌 Overview
This project transforms raw daily Excel production logs into an automated analytical dashboard. Built as an end-to-end data solution, it automates data cleaning, builds a structured data model, calculates core industrial metrics like Overall Equipment Effectiveness (OEE), and provides interactive visual analytics for operational reporting.

## 🛠️ Architecture & Data Pipeline
1. **Source Data:** Extraction of multi-tab Excel records (Production output, Downtime, Defect logs, Machine/Shift tables).
2. **ETL Process:** Power Query for data cleaning, type enforcement, handling missing values, and unpivoting records.
3. **Data Modeling:** Star-schema structure separating Fact tables (Production & Downtime events) and Dimension tables (Machines, Shifts, Dates).
4. **Analytics Layer:** Custom DAX measures for real-time KPI tracking.
5. **Visualization:** Interactive multi-page Power BI dashboard with dynamic filtering by Date, Line, Machine, and Shift.

## 📊 Key Metrics & KPIs Tracked
* **Overall Equipment Effectiveness (OEE):** Availability × Performance × Quality
* **Production Efficiency:** Actual Units vs. Planned Targets
* **Downtime Analysis:** Total Duration, Downtime Frequency, and Reason Pareto Analysis
* **Quality Metrics:** Total Defect Count, Defect Rates, and Categorized Scrappage Analysis

## 🖥️ Recommended Dashboard Views
* **Management Overview:** Executive summary of high-level OEE, total output, and target achievements.
* **Production Analysis:** Historical output trends compared against daily production targets.
* **Downtime Analysis:** Machine reliability breakdowns and downtime root-cause analysis.
* **Quality Analysis:** Defect distribution trends and yield rates.

## 🚀 Tech Stack
* **ETL & Data Processing:** Power Query (M Language)
* **Data Modeling & Visualization:** Power BI Desktop / Power BI Service
* **Calculations:** DAX (Data Analysis Expressions)
* **Source Systems:** Microsoft Excel
