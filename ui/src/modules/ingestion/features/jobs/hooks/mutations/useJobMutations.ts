import { useMutation } from "@tanstack/react-query"

import { trackEvent, AnalyticsEvent } from "@/core/analytics"

import { jobsKeys } from "../../constants"
import { jobService } from "../../services"
import { JobBase, StreamDifferenceRequest } from "../../types"

// mutationKey: jobsKeys.all() tells the global MutationCache (in App.tsx) to
// invalidate all job-related queries after this mutation succeeds.
// Use it when the mutation changes job data (create, update, delete, status changes).
// Omit it for mutations that don't affect the job query cache.

export const useCreateJob = () => {
	return useMutation({
		mutationKey: jobsKeys.all(),
		mutationFn: (job: JobBase) => jobService.createJob(job),
	})
}

export const useUpdateJob = () => {
	return useMutation({
		mutationKey: jobsKeys.all(),
		mutationFn: ({ jobId, job }: { jobId: string; job: JobBase }) =>
			jobService.updateJob(jobId, job),
	})
}

export const useDeleteJob = () => {
	return useMutation({
		mutationKey: jobsKeys.all(),
		mutationFn: (jobId: number) => jobService.deleteJob(jobId),
	})
}

export const useCancelJob = () => {
	return useMutation({
		mutationKey: jobsKeys.all(),
		mutationFn: (jobId: string) => jobService.cancelJob(jobId),
	})
}

export const useSyncJob = () => {
	return useMutation({
		mutationKey: jobsKeys.all(),
		mutationFn: (jobId: string) => jobService.syncJob(jobId),
	})
}

export const useActivateJob = () => {
	return useMutation({
		mutationKey: jobsKeys.all(),
		mutationFn: ({ jobId, activate }: { jobId: string; activate: boolean }) =>
			jobService.activateJob(jobId, activate),
		// tracked here so every pause toggle (jobs list, source/destination edit) reports it
		onSuccess: (_, { jobId, activate }) => {
			if (!activate) trackEvent(AnalyticsEvent.JobPaused, { job_id: jobId })
		},
	})
}

export const useClearDestination = () => {
	return useMutation({
		mutationKey: jobsKeys.all(),
		mutationFn: (jobId: string) => jobService.clearDestination(jobId),
	})
}

export const useStreamDifference = () => {
	return useMutation({
		mutationFn: ({
			jobId,
			request,
		}: {
			jobId: string
			request: StreamDifferenceRequest
		}) => jobService.getStreamDifference(jobId, request),
	})
}

export const useDownloadTaskLogs = () => {
	return useMutation({
		mutationFn: ({ jobId, filePath }: { jobId: string; filePath: string }) =>
			jobService.downloadTaskLogs(jobId, filePath),
	})
}
