
const SkeletonLine = ({ width = "w-full" }: { width?: string }) => (
    <div className={`h-4 ${width} rounded bg-gray-200 animate-pulse`} />
)

const SkeletonField = () => (
    <div className="space-y-2">
        <SkeletonLine width="w-1/3" />
        <div className="h-10 w-full rounded-lg bg-gray-200 animate-pulse" />
    </div>
)

const EndpointConfigSkeleton = () => (
    <div role="status" aria-live="polite">
        <span className="sr-only">Loading schema...</span>

        <div aria-hidden="true">
            <div className="mb-6 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
                <div className="mb-6 space-y-3">
                    <SkeletonLine width="w-48" />
                    <SkeletonLine width="w-2/3" />
                </div>

                <div className="space-y-6">
                    <SkeletonField />
                    <SkeletonField />

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <SkeletonField />
                        <SkeletonField />
                    </div>

                    <SkeletonField />
                    <SkeletonField />
                </div>
            </div>
        </div>
    </div>
)

export default EndpointConfigSkeleton
