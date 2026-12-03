import { Page, Locator, expect } from "@playwright/test"

import { BasePage } from "./BasePage"
import { TIMEOUTS } from "../../playwright.config"
import { pollToClickAndVerifyText } from "../utils/page-utils"

export class JobsPage extends BasePage {
	readonly createJobButton: Locator
	readonly jobsTitle: Locator
	readonly jobsLink: Locator
	readonly activeTab: Locator
	readonly inactiveTab: Locator
	readonly savedTab: Locator
	readonly jobTable: Locator

	constructor(page: Page) {
		super(page)
		this.createJobButton = page.getByTestId("create-job-button")
		this.jobsTitle = page.locator("h1", { hasText: "Jobs" })
		this.jobsLink = page.getByRole("link", { name: "Jobs" })
		this.activeTab = page.getByRole("tab", { name: "Active" })
		this.inactiveTab = page.getByRole("tab", { name: "Inactive" })
		this.savedTab = page.getByRole("tab", { name: "Saved" })
		this.jobTable = page.locator(".ant-table-tbody")
	}

	async goto() {
		await super.goto("/jobs")
	}

	async navigateToJobs() {
		await this.jobsLink.click()
	}

	async clickCreateJob() {
		await this.createJobButton.click()
	}

	async expectJobsPageVisible() {
		await this.expectVisible(this.jobsTitle)
		await this.expectVisible(this.createJobButton)
	}

	async getJobRow(jobName: string) {
		return this.page.getByTestId(`job-${jobName}`)
	}

	async syncJob(jobName: string) {
		const jobRow = await this.getJobRow(jobName)
		await jobRow.click()
		const syncNowBtn = this.page.getByText("Sync now")
		await expect(syncNowBtn).toBeVisible()
		await expect(syncNowBtn).toBeEnabled()

		// Click the button AND wait for the navigation to the history page
		await Promise.all([
			this.page.waitForURL("**/history", { timeout: 10000 }), // Wait up to 10s for the redirect
			syncNowBtn.click(),
		])
	}

	async editJob(jobName: string) {
		const jobRow = await this.getJobRow(jobName)
		await jobRow.getByRole("button").click()
		await this.page.getByText("Edit").click()
	}

	async viewLogs(jobName: string) {
		const jobRow = await this.getJobRow(jobName)
		await jobRow.getByRole("button").click()
		await this.page.getByText("View logs").click()
	}

	async expectJobExists(jobName: string) {
		const jobRow = this.page.getByTestId(`job-${jobName}`)
		await expect(jobRow).toBeVisible()
	}

	async expectJobNotExists(jobName: string) {
		const jobRow = await this.getJobRow(jobName)
		await expect(jobRow).not.toBeVisible()
	}

	async switchToInactiveTab() {
		await this.inactiveTab.click()
	}

	async switchToActiveTab() {
		await this.activeTab.click()
	}

	async switchToSavedTab() {
		await this.savedTab.click()
	}

	async viewJobLogs(jobName?: string) {
		await this.page.waitForLoadState("networkidle", {
			timeout: TIMEOUTS.LONG,
		})

		// Dynamic getter so Playwright re-evaluates the DOM on every retry loop
		const getViewLogsButton = () => {
			const container = jobName
				? this.page.getByTestId(`job-${jobName}`)
				: this.page
			return container.getByRole("button", { name: "View logs" }).first()
		}

		// Playwright will retry this block until the assertions inside pass
		await expect(async () => {
			const btn = getViewLogsButton()

			// If the job hasn't appeared yet, force a hard reload
			if (!(await btn.isVisible())) {
				await this.page.reload()
				await this.page.waitForLoadState("networkidle")
			}

			// Attempt to assert visibility. If this fails, expect.toPass() catches the error and retries.
			await expect(btn).toBeVisible({ timeout: 2000 })
		}).toPass({
			timeout: TIMEOUTS.LONG,
			intervals: [3000], // Wait 3 seconds between reload attempts
		})

		const finalBtn = getViewLogsButton()
		await expect(finalBtn).toBeEnabled({ timeout: TIMEOUTS.LONG })
		await finalBtn.click()
	}

	async viewJobConfigurations() {
		await this.page
			.getByRole("button", { name: "View job configurations" })
			.click()
	}

	async expectLogsCellVisible() {
		await expect(
			this.page.getByRole("cell", { name: "Total records read:" }),
		).toBeVisible()
	}

	async waitForSyncCompletionLogs() {
		// Find the refresh button using test id
		const refreshButton = this.page.getByTestId("refresh-logs-button")

		// Poll every 5 seconds for up to the LONG timeout.
		// The worker logs "successfully cleaned up and persisted state" as the last
		// step of every sync, so it is always the bottom row. The logs list is
		// virtualized: rows further up (e.g. the CLI's "Total records read:") are
		// not in the DOM once the list scrolls to the bottom.
		await pollToClickAndVerifyText(
			this.page,
			refreshButton,
			"successfully cleaned up and persisted state",
		)

		// Wait 5 seconds after the message appears as requested
		await this.page.waitForTimeout(5000)
	}

	async expectJobStatus(jobName: string, expectedStatus: string) {
		const row = this.page.getByRole("row").filter({ hasText: jobName }).first()
		await expect(row).toContainText(expectedStatus)
	}
}
