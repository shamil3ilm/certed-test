import type { Profile } from '@/lib/auth/profile'
import { FileText } from 'lucide-react'
import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_CATEGORY_VALUES,
  documentCategoryLabel,
  type DocumentCategory,
} from '@/lib/documents/categories'
import { classworkUrl, loadClassworkPageData } from '@/lib/services/page-data/classwork'
import { AssignmentStateFields } from './sections'
import {
  AlertBanner,
  ArchivedList,
  Badge,
  Card,
  DateFilterField,
  EmptyState,
  ExternalActionLink,
  FilterBar,
  SearchFilterField,
  SectionLabel,
  SelectFilterField,
} from '@/lib/ui'
import { deleteResourceAction, restoreResourceAction } from '../../../assignments/manage-actions'
import { CommentThread } from '../../../CommentThread'
import { ConfirmSubmit } from '../../../ConfirmSubmit'
import { SubmitButton } from '../../../form'
import { LocalTime } from '../../../LocalTime'
import { EditResource } from '../../../resources/EditResource'
import { UploadForm } from '../../../resources/UploadForm'
import { VersionHistory } from '../../../resources/VersionHistory'
import { drivePreviewUrl } from '@/lib/documents/preview'
import { DrivePreview } from '../DrivePreview'

type ClassworkPageData = Awaited<ReturnType<typeof loadClassworkPageData>>
type DocumentView = ClassworkPageData['documentsByCategory'][DocumentCategory][number]

function DocumentCard({
  view,
  data,
  me,
  courseId,
}: {
  view: DocumentView
  data: ClassworkPageData
  me: Profile
  courseId: string
}) {
  const doc = view.document
  const preview = drivePreviewUrl(doc.drive_link)
  return (
    <Card as="li" className="p-5">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-secondary/15 text-secondary-ink">
          <FileText className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-slate-900">{doc.title}</p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
            {doc.subject && <Badge tone="primary">{doc.subject}</Badge>}
            {doc.file_type && <Badge>{doc.file_type}</Badge>}
            {data.canManage && (
              <Badge tone={doc.visibility === 'staff' ? 'warning' : 'slate'}>
                {doc.visibility === 'staff' ? 'Staff only' : 'Whole class'}
              </Badge>
            )}
          </div>
          {doc.description && <p className="mt-1.5 text-sm text-slate-600">{doc.description}</p>}
          <p className="mt-1.5 text-xs text-slate-600">
            <LocalTime iso={doc.created_at} mode="date" /> - {doc.download_count} download
            {doc.download_count === 1 ? '' : 's'}
          </p>
        </div>
        <ExternalActionLink href={`/api/resources/${doc.id}/download`} className="shrink-0">
          Open
        </ExternalActionLink>
      </div>

      {preview && (
        <DrivePreview
          src={preview}
          title={`Preview of ${doc.title}`}
          summary="Preview"
          className="mt-3"
          summaryClassName="cursor-pointer text-xs font-medium text-primary transition hover:underline"
          iframeClassName="mt-2 h-96 w-full rounded-lg border border-slate-200"
        />
      )}

      {/* Restoring a version is an edit, so it follows the same per-document right. */}
      <VersionHistory resourceId={doc.id} classId={courseId} versions={view.versions} canManage={view.canEdit} />

      {(view.canEdit || view.canDelete) && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {view.canEdit && <EditResource resource={doc} />}
          {view.canDelete && (
            <form action={deleteResourceAction}>
              <input type="hidden" name="id" value={doc.id} />
              <input type="hidden" name="class_id" value={courseId} />
              <ConfirmSubmit
                className="btn btn-sm btn-danger"
                title="Remove this document?"
                message={`"${doc.title}" is hidden from the class but kept on record.`}
                confirmLabel="Remove"
                pendingLabel="Removing..."
                aria-label={`Remove document ${doc.title}`}
              >
                Remove
              </ConfirmSubmit>
            </form>
          )}
        </div>
      )}

      <CommentThread
        entityType="resource"
        entityId={doc.id}
        me={{ id: me.id, role: me.role }}
        initialComments={view.comments}
        placeholder="Ask a question or discuss..."
      />
    </Card>
  )
}

export function MaterialsSection({ data, me, courseId }: { data: ClassworkPageData; me: Profile; courseId: string }) {
  const { filters } = data
  // When a category filter is active, show only that section; otherwise all four.
  const visibleCategories: DocumentCategory[] = filters.category ? [filters.category] : [...DOCUMENT_CATEGORY_VALUES]

  return (
    <section id="materials" className="scroll-mt-20 space-y-4">
      <SectionLabel>Documents</SectionLabel>
      {data.canManageContent && <UploadForm classes={data.classList} />}

      <FilterBar
        action="#materials"
        clearHref={classworkUrl(
          data,
          { q: '', category: '', subject: '', from: '', to: '', sort: 'latest' },
          'materials',
        )}
        showClear={data.hasActiveFilters}
        applyLabel="Apply"
      >
        <SearchFilterField name="q" defaultValue={filters.q} placeholder="Title, subject, description..." />
        <SelectFilterField label="Category" name="cat" defaultValue={filters.category}>
          <option value="">All categories</option>
          {DOCUMENT_CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </SelectFilterField>
        <SearchFilterField
          label="Subject"
          name="subj"
          defaultValue={filters.subject}
          placeholder="e.g. Maths"
          className="sm:w-40"
          inputClassName="sm:w-40"
        />
        <DateFilterField label="From" name="from" defaultValue={filters.from} />
        <DateFilterField label="To" name="to" defaultValue={filters.to} />
        <SelectFilterField label="Sort" name="sort" defaultValue={filters.sort}>
          <option value="latest">Latest first</option>
          <option value="oldest">Oldest first</option>
        </SelectFilterField>
        {/* This GET form submits only its own fields, so the assignment list's page and
            type travel as hidden ones - otherwise filtering documents would send a reader
            browsing page 4 of the assignments back to page 1 of an unfiltered list. */}
        <AssignmentStateFields state={data} />
      </FilterBar>

      {/* A capped read has to SAY it is capped, or the filters above imply the view is the
          whole library. Grouping by category is what stops this being paged outright. */}
      {data.documentsTruncated && (
        <AlertBanner tone="warning">
          Showing the most recent {data.documentsShown} of {data.documentTotal} materials. Narrow the search or date
          range above to reach the rest.
        </AlertBanner>
      )}

      {data.documentTotal === 0 ? (
        <EmptyState>
          {data.hasActiveFilters ? 'No materials match these filters.' : 'No materials uploaded yet.'}
        </EmptyState>
      ) : (
        visibleCategories.map((category) => {
          const views = data.documentsByCategory[category]
          return (
            <div key={category} className="space-y-2">
              <h3 className="text-sm font-semibold text-slate-700">
                {documentCategoryLabel(category)}{' '}
                <span className="text-xs font-normal text-slate-600">({views.length})</span>
              </h3>
              {views.length === 0 ? (
                <p className="text-sm text-slate-600">No materials in this category.</p>
              ) : (
                <ul className="space-y-3">
                  {views.map((view) => (
                    <DocumentCard key={view.document.id} view={view} data={data} me={me} courseId={courseId} />
                  ))}
                </ul>
              )}
            </div>
          )
        })
      )}

      {data.canManageContent &&
        (() => {
          const editable = new Set(data.archivedDocumentEditableIds)
          const restorable = data.archivedDocuments.filter((doc) => editable.has(doc.id))
          if (restorable.length === 0) return null
          return (
            <ArchivedList
              count={restorable.length}
              singularLabel="archived document"
              items={restorable.map((doc) => ({
                key: doc.id,
                label: (
                  <>
                    {doc.title} <span className="text-slate-600">({documentCategoryLabel(doc.category)})</span>
                  </>
                ),
                action: (
                  <form action={restoreResourceAction}>
                    <input type="hidden" name="id" value={doc.id} />
                    <input type="hidden" name="class_id" value={courseId} />
                    <SubmitButton className="btn-sm btn-success" pendingLabel="...">
                      Restore
                    </SubmitButton>
                  </form>
                ),
              }))}
            />
          )
        })()}
    </section>
  )
}
