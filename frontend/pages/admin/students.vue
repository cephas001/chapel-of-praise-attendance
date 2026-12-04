<template>
  <div class="min-h-screen bg-canvas pb-12 font-sans text-ink">
    <main class="mx-auto max-w-6xl px-5 pt-6 sm:px-8">
      <LedgerPageHeader title="Student data" eyebrow="Roster & attendance">
        <template #actions>
          <NuxtLink
            to="/admin"
            class="led-eyebrow inline-flex min-h-11 items-center gap-1.5 py-2 transition-colors hover:text-ink"
          >
            <Icon name="material-symbols:arrow-back" class="text-base" />
            admin
          </NuxtLink>
        </template>
      </LedgerPageHeader>

      <div class="mt-6">
        <nav aria-label="Student data sections" class="overflow-x-auto">
          <div class="flex w-max min-w-full gap-6 border-b border-rule">
            <button
              v-for="tab in tabs"
              :key="tab.id"
              type="button"
              class="flex items-baseline gap-2 whitespace-nowrap border-b-2 pb-3 text-[13px] font-medium transition-colors"
              :class="
                activeTab === tab.id
                  ? 'border-chapel text-ink'
                  : 'border-transparent text-muted hover:text-ink'
              "
              :aria-current="activeTab === tab.id ? 'page' : undefined"
              @click="activeTab = tab.id"
            >
              {{ tab.label }}
            </button>
          </div>
        </nav>
      </div>

      <!-- IMPORT -->
      <section v-show="activeTab === 'import'" class="max-w-5xl pt-8">
        <div class="max-w-3xl">
          <p class="led-eyebrow">step one</p>
          <h2 class="led-display mt-2 text-[28px] sm:text-[32px]">
            Import an academic roster
          </h2>
          <p class="mt-3 text-sm leading-relaxed text-muted">
            Bring your student records in from a CSV file.
          </p>

          <div class="mt-4">
            <InfoHint
              label="What to do when importing a roster"
              align="start"
              trigger-text="What to do?"
            >
              <div class="space-y-4">
                <p class="led-eyebrow text-ink">what to do</p>

                <ol class="space-y-3 text-xs leading-relaxed">
                  <li class="flex gap-3">
                    <span
                      class="inline-flex h-5 w-5 shrink-0 items-center justify-center border border-rule bg-inset font-mono text-[10px] text-ink"
                      >1</span
                    >
                    <span>
                      <strong class="font-semibold text-ink"
                        >Choose your file.</strong
                      >
                      Pick the CSV that contains the students you want to add or
                      update.
                    </span>
                  </li>
                  <li class="flex gap-3">
                    <span
                      class="inline-flex h-5 w-5 shrink-0 items-center justify-center border border-rule bg-inset font-mono text-[10px] text-ink"
                      >2</span
                    >
                    <span>
                      <strong class="font-semibold text-ink"
                        >Check the columns.</strong
                      >
                      Tell us which column holds each detail, such as matric
                      number, name, department, level, or hostel.
                    </span>
                  </li>
                  <li class="flex gap-3">
                    <span
                      class="inline-flex h-5 w-5 shrink-0 items-center justify-center border border-rule bg-inset font-mono text-[10px] text-ink"
                      >3</span
                    >
                    <span>
                      <strong class="font-semibold text-ink"
                        >Preview the changes.</strong
                      >
                      We show what will be added or filled in before anything is
                      saved.
                    </span>
                  </li>
                  <li class="flex gap-3">
                    <span
                      class="inline-flex h-5 w-5 shrink-0 items-center justify-center border border-rule bg-inset font-mono text-[10px] text-ink"
                      >4</span
                    >
                    <span>
                      <strong class="font-semibold text-ink"
                        >Import when ready.</strong
                      >
                      Existing values stay as they are unless you choose to
                      overwrite them.
                    </span>
                  </li>
                </ol>

                <p class="border-t border-rule pt-3 text-xs leading-relaxed">
                  A Matric Number column is required. Any extra columns are
                  saved automatically as new details for future imports and
                  exports.
                </p>
              </div>
            </InfoHint>
          </div>
        </div>

        <div class="mt-7 border border-rule bg-white p-5 sm:p-7">
          <div
            class="flex flex-col items-start justify-between gap-4 border border-dashed border-rule-strong bg-inset/40 p-5 sm:flex-row sm:items-center"
            :class="isDragOver ? 'border-chapel bg-chapel/5' : ''"
            @dragenter.prevent="isDragOver = true"
            @dragover.prevent="isDragOver = true"
            @dragleave.prevent="isDragOver = false"
            @drop.prevent="onDrop"
          >
            <div class="min-w-0">
              <p class="text-sm font-semibold">
                {{ selectedFile ? selectedFile.name : "Choose a CSV file" }}
              </p>
              <p class="mt-1 text-xs leading-relaxed text-muted">
                {{
                  selectedFile
                    ? `${formatNumber(selectedFile.size)} bytes • CSV only`
                    : "Drag and drop here, or choose a file. Maximum 10 MB."
                }}
              </p>
            </div>

            <div class="flex shrink-0 items-center gap-3">
              <input
                ref="fileInput"
                type="file"
                accept=".csv,text/csv"
                class="sr-only"
                @change="onFileChange"
              />
              <button
                type="button"
                class="border border-rule-strong bg-white px-4 py-2.5 text-sm font-semibold transition-colors hover:border-ink"
                @click="fileInput?.click()"
              >
                {{ selectedFile ? "Choose another" : "Choose file" }}
              </button>
              <button
                v-if="selectedFile"
                type="button"
                class="led-eyebrow py-2 transition-colors hover:text-ink"
                @click="resetAll"
              >
                clear
              </button>
            </div>
          </div>

          <div class="mt-5 flex flex-wrap items-end gap-4">
            <label class="flex flex-col gap-1.5">
              <span class="text-xs font-semibold text-muted">Header row</span>
              <input
                v-model.number="headerRow"
                type="number"
                min="1"
                max="20"
                class="w-24 border border-rule-strong px-3 py-2 text-sm focus-visible:border-chapel"
              />
            </label>

            <button
              type="button"
              class="border border-rule-strong bg-white px-4 py-2.5 text-sm font-semibold transition-colors hover:border-ink disabled:opacity-50"
              :disabled="!selectedFile || isInspecting"
              @click="inspectFile"
            >
              <span class="inline-flex items-center gap-2">
                <Icon
                  :name="
                    isInspecting
                      ? 'material-symbols:sync'
                      : 'material-symbols:search'
                  "
                  class="text-base"
                  :class="{ 'animate-spin': isInspecting }"
                />
                {{ isInspecting ? "Inspecting…" : "Inspect file" }}
              </span>
            </button>

            <p class="pb-2 text-xs text-muted">
              Change this if your column headings are not on the first row.
            </p>
          </div>

          <p
            v-if="fatalErrors.length && !inspectData"
            class="mt-4 border-l-2 border-status-error bg-[#fdf0ef] px-4 py-3 text-xs leading-relaxed text-status-error"
          >
            {{ fatalErrors[0]?.reason || fatalErrors[0]?.message }}
          </p>
        </div>

        <template v-if="inspectData">
          <div class="mt-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p class="led-eyebrow">step two</p>
              <h3 class="led-display mt-2 text-[24px]">Map the columns</h3>
            </div>
            <p class="text-xs text-muted">
              {{ formatNumber(inspectData.file.totalRows) }} data rows •
              {{ inspectData.columns.length }} columns
            </p>
          </div>

          <div class="mt-4 overflow-x-auto border border-rule bg-white">
            <table class="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr class="border-b border-rule bg-inset text-xs text-muted">
                  <th class="px-4 py-3 font-semibold">CSV column</th>
                  <th class="px-4 py-3 font-semibold">Sample values</th>
                  <th class="w-72 px-4 py-3 font-semibold">Import as</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-rule">
                <tr
                  v-for="column in inspectData.columns"
                  :key="column.index"
                  class="align-top"
                  :class="
                    mappingSelections[column.index] === 'core:matric_number'
                      ? 'bg-chapel/5'
                      : ''
                  "
                >
                  <td class="px-4 py-3">
                    <p class="font-medium">{{ column.header }}</p>
                    <p class="mt-0.5 text-[11px] text-muted">
                      column {{ column.index + 1 }}
                    </p>
                  </td>
                  <td class="px-4 py-3 text-xs text-muted">
                    {{
                      column.samples.length ? column.samples.join(" · ") : "—"
                    }}
                  </td>
                  <td class="px-4 py-3">
                    <select
                      v-model="mappingSelections[column.index]"
                      class="w-full border border-rule-strong bg-white px-3 py-2 text-xs focus-visible:border-chapel"
                    >
                      <option value="skip">Do not import</option>
                      <optgroup label="Core student fields">
                        <option
                          v-for="field in inspectData.fields.core"
                          :key="field.key"
                          :value="`core:${field.key}`"
                        >
                          {{ field.label }}
                        </option>
                      </optgroup>
                      <optgroup
                        v-if="inspectData.fields.custom.length"
                        label="Existing custom fields"
                      >
                        <option
                          v-for="field in inspectData.fields.custom"
                          :key="field.key"
                          :value="`field:${field.key}`"
                        >
                          {{ field.label }}
                        </option>
                      </optgroup>
                      <option value="new">
                        Create new field: {{ column.header }}
                      </option>
                    </select>

                    <p
                      v-if="
                        mappingSelections[column.index] === 'core:matric_number'
                      "
                      class="mt-1.5 text-[11px] font-medium text-chapel"
                    >
                      Required identity column
                    </p>
                    <p
                      v-else-if="mappingSelections[column.index] === 'new'"
                      class="mt-1.5 text-[11px] text-muted"
                    >
                      New field will be added to the registry.
                    </p>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div
            v-if="!hasMatricColumn"
            class="mt-3 border-l-2 border-status-error bg-[#fdf0ef] px-4 py-3 text-xs text-status-error"
          >
            Select exactly one column as Matric Number before previewing.
          </div>
          <div
            v-else-if="duplicateTargets.length"
            class="mt-3 border-l-2 border-status-error bg-[#fdf0ef] px-4 py-3 text-xs text-status-error"
          >
            Two columns are mapped to the same field. Change one to “Do not
            import” or a different field.
          </div>

          <div class="mt-6 grid gap-4 sm:grid-cols-2">
            <label
              class="flex cursor-pointer items-start gap-3 border border-rule bg-white p-4"
            >
              <input
                v-model="createMissing"
                type="checkbox"
                class="mt-0.5 h-4 w-4 accent-chapel"
              />
              <span>
                <span class="block text-sm font-semibold"
                  >Create missing students</span
                >
                <span class="mt-1 block text-xs leading-relaxed text-muted">
                  Add students whose matric number is not in the database.
                </span>
              </span>
            </label>

            <label
              class="flex cursor-pointer items-start gap-3 border border-rule bg-white p-4"
            >
              <input
                v-model="overwrite"
                type="checkbox"
                class="mt-0.5 h-4 w-4 accent-chapel"
              />
              <span>
                <span class="block text-sm font-semibold"
                  >Overwrite existing values</span
                >
                <span class="mt-1 block text-xs leading-relaxed text-muted">
                  Replace existing values with the CSV value.
                </span>
              </span>
            </label>
          </div>

          <div class="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              class="bg-chapel px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-chapel-strong disabled:opacity-50"
              :disabled="!canPreview"
              @click="previewImport"
            >
              <span class="inline-flex items-center gap-2">
                <Icon
                  :name="
                    isPreviewing
                      ? 'material-symbols:sync'
                      : 'material-symbols:manage-search'
                  "
                  class="text-base"
                  :class="{ 'animate-spin': isPreviewing }"
                />
                {{ isPreviewing ? "Previewing…" : "Preview import" }}
              </span>
            </button>

            <button
              type="button"
              class="border border-rule-strong bg-white px-5 py-3 text-sm font-semibold transition-colors hover:border-ink disabled:opacity-50"
              :disabled="!canApply"
              @click="applyImport"
            >
              <span class="inline-flex items-center gap-2">
                <Icon
                  :name="
                    isApplying
                      ? 'material-symbols:sync'
                      : 'material-symbols:upload'
                  "
                  class="text-base"
                  :class="{ 'animate-spin': isApplying }"
                />
                {{ isApplying ? "Importing…" : "Import roster" }}
              </span>
            </button>

            <p v-if="!previewData && !applyResult" class="text-xs text-muted">
              Preview is required before importing.
            </p>
          </div>

          <details class="mt-6 border border-rule bg-white">
            <summary
              class="cursor-pointer px-4 py-3 text-xs font-semibold text-muted hover:text-ink"
            >
              Database fields ({{ inspectData.fields.totalStudents }} students)
            </summary>
            <div class="border-t border-rule px-4 py-4">
              <p class="led-eyebrow">core</p>
              <div class="mt-2 flex flex-wrap gap-2">
                <span
                  v-for="field in inspectData.fields.core"
                  :key="field.key"
                  class="border border-rule bg-inset px-2.5 py-1 text-[11px]"
                >
                  {{ field.label }}:
                  <span class="font-mono">{{
                    formatNumber(field.filled)
                  }}</span>
                </span>
              </div>
              <template v-if="inspectData.fields.custom.length">
                <p class="led-eyebrow mt-4">custom</p>
                <div class="mt-2 flex flex-wrap gap-2">
                  <span
                    v-for="field in inspectData.fields.custom"
                    :key="field.key"
                    class="border border-rule bg-inset px-2.5 py-1 text-[11px]"
                  >
                    {{ field.label }}:
                    <span class="font-mono">{{
                      formatNumber(field.filled)
                    }}</span>
                  </span>
                </div>
              </template>
            </div>
          </details>

          <div
            v-if="fatalErrors.length"
            class="mt-6 border border-status-error bg-[#fdf0ef] p-4"
          >
            <p class="text-sm font-semibold text-status-error">
              The file could not be previewed
            </p>
            <ul
              class="mt-2 space-y-1 text-xs leading-relaxed text-status-error"
            >
              <li
                v-for="(error, index) in fatalErrors.slice(0, 20)"
                :key="index"
              >
                {{ error.reason || error.message }}
              </li>
            </ul>
            <button
              v-if="fatalErrors.length"
              type="button"
              class="mt-3 text-xs font-semibold underline underline-offset-4"
              @click="downloadErrorReport(fatalErrors, 'import-errors.csv')"
            >
              Download error CSV
            </button>
          </div>

          <div v-if="previewData" class="mt-8 border border-rule bg-white">
            <div
              class="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-5 py-4"
            >
              <div>
                <p class="led-eyebrow">preview</p>
                <h3 class="led-display mt-1 text-[22px]">
                  {{
                    previewData.summary.rowsValid > 0
                      ? "Ready to import"
                      : "Nothing to import"
                  }}
                </h3>
              </div>
              <button
                v-if="previewData.errors.length"
                type="button"
                class="text-xs font-semibold underline underline-offset-4"
                @click="
                  downloadErrorReport(previewData.errors, 'import-errors.csv')
                "
              >
                Download {{ previewData.errors.length }} error rows
              </button>
            </div>

            <div class="grid grid-cols-2 gap-px bg-rule sm:grid-cols-4">
              <div
                v-for="stat in previewStats"
                :key="stat.label"
                class="bg-white px-4 py-4"
              >
                <p class="font-mono text-[24px] leading-none tabular-nums">
                  {{ formatNumber(stat.value) }}
                </p>
                <p class="led-eyebrow mt-2">{{ stat.label }}</p>
              </div>
            </div>

            <div class="border-t border-rule px-5 py-4">
              <div
                v-if="previewData.newFields.length"
                class="flex flex-wrap items-center gap-2"
              >
                <span class="led-eyebrow">new fields</span>
                <span
                  v-for="field in previewData.newFields"
                  :key="field.key"
                  class="border border-rule bg-inset px-2.5 py-1 text-[11px]"
                >
                  {{ field.label }}
                </span>
              </div>

              <p
                v-if="previewData.warningCount"
                class="mt-3 text-xs leading-relaxed text-muted"
              >
                {{ previewData.warningCount }} warning(s). The matric prefix was
                kept where it disagreed with the programme/department value.
              </p>

              <p
                v-if="previewData.errorCount"
                class="mt-3 text-xs leading-relaxed text-status-error"
              >
                {{ previewData.errorCount }} row/cell error(s). Valid rows will
                still import; the error report includes the first
                {{ previewData.errors.length }}.
              </p>

              <details
                v-if="previewData.errors.length"
                class="mt-3 border border-rule"
              >
                <summary
                  class="cursor-pointer px-3 py-2 text-xs font-semibold text-muted hover:text-ink"
                >
                  Show errors
                </summary>
                <div class="max-h-64 overflow-auto border-t border-rule">
                  <table class="w-full text-left text-[11px]">
                    <thead class="bg-inset text-muted">
                      <tr>
                        <th class="px-3 py-2">Row</th>
                        <th class="px-3 py-2">Matric</th>
                        <th class="px-3 py-2">Column</th>
                        <th class="px-3 py-2">Reason</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-rule">
                      <tr
                        v-for="(error, index) in previewData.errors"
                        :key="index"
                      >
                        <td class="px-3 py-1.5 font-mono">
                          {{ error.rowNumber || "—" }}
                        </td>
                        <td class="px-3 py-1.5 font-mono">
                          {{ error.matric || "—" }}
                        </td>
                        <td class="px-3 py-1.5">{{ error.column || "—" }}</td>
                        <td class="px-3 py-1.5">{{ error.reason }}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </details>
            </div>
          </div>

          <div
            v-if="applyResult"
            class="mt-8 border border-chapel/40 bg-chapel/5 p-5 sm:p-6"
          >
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p class="led-eyebrow text-chapel">import complete</p>
                <h3 class="led-display mt-2 text-[24px]">
                  {{ formatNumber(applyResult.summary.rowsValid) }} rows
                  processed
                </h3>
                <p class="mt-2 text-xs leading-relaxed text-muted">
                  Batch
                  <span class="font-mono">{{ applyResult.batchId }}</span> •
                  {{ formatNumber(applyResult.summary.rowsCreated) }} created,
                  {{ formatNumber(applyResult.summary.rowsMatched) }} matched,
                  {{ formatNumber(applyResult.summary.cellsFilled) }} cells
                  filled,
                  {{ formatNumber(applyResult.summary.cellsConflicted) }}
                  conflicts.
                </p>
              </div>
              <button
                type="button"
                class="border border-rule-strong bg-white px-4 py-2.5 text-sm font-semibold hover:border-ink"
                @click="resetAll"
              >
                Import another file
              </button>
            </div>
            <p
              v-if="applyResult.errorCount"
              class="mt-3 text-xs leading-relaxed text-status-error"
            >
              {{ applyResult.errorCount }} row/cell error(s) were skipped.
              <button
                type="button"
                class="font-semibold underline underline-offset-4"
                @click="
                  downloadErrorReport(applyResult.errors, 'import-errors.csv')
                "
              >
                Download the first {{ applyResult.errors.length }} error rows
              </button>
            </p>
          </div>
        </template>
      </section>

      <!-- EXPORT -->
      <section v-show="activeTab === 'export'" class="max-w-3xl pt-8">
        <p class="led-eyebrow">attendance workbook</p>
        <h2 class="led-display mt-2 text-[28px] sm:text-[32px]">
          Export by event
        </h2>
        <p class="mt-3 text-sm leading-relaxed text-muted">
          Create a student attendance spreadsheet for one event.
        </p>

        <div class="mt-4">
          <InfoHint
            label="What to do when exporting a workbook"
            align="start"
            trigger-text="What to do?"
          >
            <div class="space-y-4">
              <p class="led-eyebrow text-ink">what to do</p>

              <ol class="space-y-3 text-xs leading-relaxed">
                <li class="flex gap-3">
                  <span
                    class="inline-flex h-5 w-5 shrink-0 items-center justify-center border border-rule bg-inset font-mono text-[10px] text-ink"
                    >1</span
                  >
                  <span>
                    <strong class="font-semibold text-ink"
                      >Choose the event.</strong
                    >
                    Pick the event whose attendance you want to review.
                  </span>
                </li>
                <li class="flex gap-3">
                  <span
                    class="inline-flex h-5 w-5 shrink-0 items-center justify-center border border-rule bg-inset font-mono text-[10px] text-ink"
                    >2</span
                  >
                  <span>
                    <strong class="font-semibold text-ink"
                      >Choose who to show first.</strong
                    >
                    Students who signed in and out, or students who signed in?
                  </span>
                </li>
                <li class="flex gap-3">
                  <span
                    class="inline-flex h-5 w-5 shrink-0 items-center justify-center border border-rule bg-inset font-mono text-[10px] text-ink"
                    >3</span
                  >
                  <span>
                    <strong class="font-semibold text-ink"
                      >Check the count.</strong
                    >
                    Make sure the number of students in each group looks right.
                  </span>
                </li>
                <li class="flex gap-3">
                  <span
                    class="inline-flex h-5 w-5 shrink-0 items-center justify-center border border-rule bg-inset font-mono text-[10px] text-ink"
                    >4</span
                  >
                  <span>
                    <strong class="font-semibold text-ink"
                      >Download the workbook.</strong
                    >
                    Open it in Excel or any spreadsheet app.
                  </span>
                </li>
              </ol>

              <p class="border-t border-rule pt-3 text-xs leading-relaxed">
                Every workbook has two sheets: the group you chose and everyone
                else.
              </p>
            </div>
          </InfoHint>
        </div>

        <div class="mt-7 space-y-6 border border-rule bg-white p-5 sm:p-7">
          <div>
            <label class="text-xs font-semibold text-muted" for="event-select">
              Event
            </label>
            <select
              id="event-select"
              v-model="selectedEventId"
              class="mt-2 w-full border border-rule-strong bg-white px-3 py-3 text-sm focus-visible:border-chapel"
              :disabled="isLoadingEvents || events.length === 0"
            >
              <option value="">
                {{ isLoadingEvents ? "Loading events…" : "Select an event" }}
              </option>
              <option v-for="event in events" :key="event.id" :value="event.id">
                {{ event.name }} — {{ formatEventDate(event.date) }}
              </option>
            </select>
            <p
              v-if="!isLoadingEvents && events.length === 0"
              class="mt-2 text-xs text-muted"
            >
              No active events are available.
              <NuxtLink
                to="/admin"
                class="font-semibold underline underline-offset-4"
              >
                Create one in the event workspace.
              </NuxtLink>
            </p>
          </div>

          <fieldset>
            <legend class="text-xs font-semibold text-muted">
              Students to place in the first sheet
            </legend>
            <div class="mt-2 grid gap-2">
              <label
                v-for="option in criteriaOptions"
                :key="option.value"
                class="flex cursor-pointer items-start gap-3 border border-rule p-3 transition-colors"
                :class="
                  exportCriteria === option.value
                    ? 'border-chapel bg-chapel/5'
                    : 'bg-white hover:border-rule-strong'
                "
              >
                <input
                  v-model="exportCriteria"
                  type="radio"
                  name="export-criteria"
                  :value="option.value"
                  class="mt-0.5 h-4 w-4 accent-chapel"
                />
                <span>
                  <span class="block text-sm font-semibold">{{
                    option.label
                  }}</span>
                  <span class="mt-0.5 block text-xs leading-relaxed text-muted">
                    {{ option.description }}
                  </span>
                </span>
              </label>
            </div>
          </fieldset>

          <div
            v-if="exportPreview"
            class="grid grid-cols-3 gap-px border border-rule bg-rule"
          >
            <div class="bg-white px-4 py-4">
              <p class="font-mono text-[24px] leading-none tabular-nums">
                {{ formatNumber(exportPreview.matched) }}
              </p>
              <p class="led-eyebrow mt-2">matched</p>
            </div>
            <div class="bg-white px-4 py-4">
              <p class="font-mono text-[24px] leading-none tabular-nums">
                {{ formatNumber(exportPreview.unmatched) }}
              </p>
              <p class="led-eyebrow mt-2">other students</p>
            </div>
            <div class="bg-white px-4 py-4">
              <p class="font-mono text-[24px] leading-none tabular-nums">
                {{ formatNumber(exportPreview.totalStudents) }}
              </p>
              <p class="led-eyebrow mt-2">total</p>
            </div>
          </div>

          <p v-if="isLoadingExportPreview" class="text-xs text-muted">
            Counting students…
          </p>
          <p v-else-if="exportError" class="text-xs text-status-error">
            {{ exportError }}
          </p>

          <div class="flex flex-wrap items-center gap-3">
            <button
              type="button"
              class="bg-chapel px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-chapel-strong disabled:opacity-50"
              :disabled="!selectedEventId || isExporting"
              @click="downloadWorkbook"
            >
              <span class="inline-flex items-center gap-2">
                <Icon
                  :name="
                    isExporting
                      ? 'material-symbols:sync'
                      : 'material-symbols:download'
                  "
                  class="text-base"
                  :class="{ 'animate-spin': isExporting }"
                />
                {{ isExporting ? "Building workbook…" : "Download workbook" }}
              </span>
            </button>
            <p class="text-xs text-muted">XLSX • two sheets</p>
          </div>
        </div>

        <div
          class="mt-6 border-l-2 border-rule-strong pl-4 text-xs leading-relaxed text-muted"
        >
          The raw scan-log CSV is still available per event from the
          <NuxtLink
            to="/admin"
            class="font-semibold text-ink underline underline-offset-4"
          >
            event workspace
          </NuxtLink>
          . This workbook is the student-level view; the scan log remains the
          per-scan audit trail.
        </div>
      </section>
    </main>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { useAdmin } from "~/composables/useAdmin";
import { useAppToast } from "~/composables/useAppToast";
import { useConfirm } from "~/composables/useConfirm";

const tabs = [
  { id: "import", label: "Import roster" },
  { id: "export", label: "Attendance workbook" },
];

const criteriaOptions = [
  {
    value: "both",
    label: "Signed in & out",
    description: "Students with both a sign-in and a sign-out.",
  },
  {
    value: "in",
    label: "Signed in",
    description: "Students who signed in, whether or not they signed out.",
  },
];

const route = useRoute();
const toast = useAppToast();
const confirmDialog = useConfirm();
const { allEvents: events, isLoadingEvents, loadAllEvents } = useAdmin();

const activeTab = ref("import");
const fileInput = ref(null);
const selectedFile = ref(null);
const headerRow = ref(1);
const isInspecting = ref(false);
const inspectData = ref(null);
const mappingSelections = ref({});
const createMissing = ref(true);
const overwrite = ref(false);
const isPreviewing = ref(false);
const previewData = ref(null);
const isApplying = ref(false);
const applyResult = ref(null);
const fatalErrors = ref([]);
const isDragOver = ref(false);

const selectedEventId = ref("");
const exportCriteria = ref("both");
const exportPreview = ref(null);
const isLoadingExportPreview = ref(false);
const exportError = ref("");
const isExporting = ref(false);

const formatNumber = (value) =>
  new Intl.NumberFormat("en-NG").format(Number(value) || 0);

const formatEventDate = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
};

const selectedEvent = computed(
  () =>
    events.value.find((event) => event.id === selectedEventId.value) || null,
);

const hasMatricColumn = computed(() =>
  Object.values(mappingSelections.value).includes("core:matric_number"),
);

const duplicateTargets = computed(() => {
  const counts = new Map();

  for (const value of Object.values(mappingSelections.value)) {
    if (!value || value === "skip" || value === "new") continue;
    counts.set(value, (counts.get(value) || 0) + 1);
  }

  return [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([target]) => target);
});

const canPreview = computed(
  () =>
    Boolean(selectedFile.value) &&
    Boolean(inspectData.value) &&
    hasMatricColumn.value &&
    duplicateTargets.value.length === 0 &&
    !isInspecting.value &&
    !isPreviewing.value,
);

const canApply = computed(
  () =>
    Boolean(previewData.value) &&
    Number(previewData.value?.summary?.rowsValid) > 0 &&
    canPreview.value &&
    !isApplying.value,
);

const previewStats = computed(() => {
  const summary = previewData.value?.summary || {};
  return [
    { label: "rows read", value: summary.rowsRead },
    { label: "valid", value: summary.rowsValid },
    { label: "new students", value: summary.rowsCreated },
    { label: "matched", value: summary.rowsMatched },
    { label: "skipped", value: summary.rowsSkipped },
    { label: "cells filled", value: summary.cellsFilled },
    { label: "conflicts", value: summary.cellsConflicted },
    { label: "new fields", value: summary.fieldsToCreate },
  ];
});

const suggestedSelection = (suggested) => {
  if (!suggested || suggested.kind === "skip") return "skip";
  if (suggested.kind === "core") return `core:${suggested.key}`;
  if (suggested.kind === "field") return `field:${suggested.key}`;
  return "new";
};

const resetInspection = () => {
  inspectData.value = null;
  mappingSelections.value = {};
  previewData.value = null;
  applyResult.value = null;
  fatalErrors.value = [];
};

const resetAll = () => {
  selectedFile.value = null;
  headerRow.value = 1;
  resetInspection();
  if (fileInput.value) fileInput.value.value = "";
};

const chooseFile = (file) => {
  if (!/\.csv$/i.test(file.name)) {
    toast.error("Choose a .csv file.");
    return;
  }

  if (file.size > 10 * 1024 * 1024) {
    toast.error("The CSV must be 10 MB or smaller.");
    return;
  }

  selectedFile.value = file;
  resetInspection();
  inspectFile();
};

const onFileChange = (event) => {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (file) chooseFile(file);
};

const onDrop = (event) => {
  isDragOver.value = false;
  const file = event.dataTransfer?.files?.[0];
  if (file) chooseFile(file);
};

const readApiError = (error, fallback) => {
  const message = error?.data?.error || error?.message || fallback;

  if (Array.isArray(error?.data?.errors)) {
    fatalErrors.value = error.data.errors;
  }

  return message;
};

const inspectFile = async () => {
  if (!selectedFile.value || isInspecting.value) return;

  isInspecting.value = true;
  resetInspection();

  try {
    const form = new FormData();
    form.append("file", selectedFile.value);
    form.append(
      "options",
      JSON.stringify({ headerRow: Math.max(1, Number(headerRow.value) || 1) }),
    );

    const data = await useApiFetch("/students/import/inspect", {
      method: "POST",
      body: form,
      timeout: 60_000,
      retry: false,
    });

    inspectData.value = data;

    const next = {};
    for (const column of data.columns) {
      next[column.index] = suggestedSelection(column.suggested);
    }
    mappingSelections.value = next;
  } catch (error) {
    toast.error(readApiError(error, "Could not inspect the CSV file."));
  } finally {
    isInspecting.value = false;
  }
};

const buildMappingPayload = () =>
  inspectData.value.columns.map((column) => {
    const selection = mappingSelections.value[column.index] || "skip";

    if (selection === "new") {
      return {
        columnIndex: column.index,
        targetType: "new",
        label: column.header,
      };
    }

    if (selection.startsWith("core:")) {
      return {
        columnIndex: column.index,
        targetType: "core",
        targetKey: selection.slice("core:".length),
      };
    }

    if (selection.startsWith("field:")) {
      return {
        columnIndex: column.index,
        targetType: "field",
        targetKey: selection.slice("field:".length),
      };
    }

    return { columnIndex: column.index, targetType: "skip" };
  });

const importFormData = () => {
  const form = new FormData();
  form.append("file", selectedFile.value);
  form.append("mapping", JSON.stringify(buildMappingPayload()));
  form.append(
    "options",
    JSON.stringify({
      headerRow: Math.max(1, Number(headerRow.value) || 1),
      createMissing: createMissing.value,
      overwrite: overwrite.value,
    }),
  );
  return form;
};

const previewImport = async () => {
  if (!canPreview.value) return;

  isPreviewing.value = true;
  previewData.value = null;
  applyResult.value = null;
  fatalErrors.value = [];

  try {
    const data = await useApiFetch("/students/import/preview", {
      method: "POST",
      body: importFormData(),
      timeout: 120_000,
      retry: false,
    });

    previewData.value = data;

    if (data.summary.rowsValid === 0) {
      toast.info(
        "No valid rows were found. Check the errors and try again.",
        "Nothing to import",
      );
    } else if (data.errorCount) {
      toast.warning(
        `${data.errorCount} row/cell error(s) found. Valid rows can still import.`,
        "Preview ready",
      );
    } else {
      toast.success("Preview is ready. Review the counts before importing.");
    }
  } catch (error) {
    toast.error(readApiError(error, "Could not preview the CSV file."));
  } finally {
    isPreviewing.value = false;
  }
};

const applyImport = async () => {
  if (!canApply.value) return;

  const summary = previewData.value.summary;
  const confirmed = await confirmDialog.ask({
    title: "Import this roster?",
    message: `${formatNumber(summary.rowsCreated)} new student(s), ${formatNumber(
      summary.rowsMatched,
    )} matched student(s), and ${formatNumber(
      summary.cellsFilled,
    )} cell(s) will be written. Duplicate matrics are already blocked.`,
    confirmText: "Import roster",
    cancelText: "Review again",
    isDestructive: false,
  });

  if (!confirmed) return;

  isApplying.value = true;
  fatalErrors.value = [];

  try {
    const data = await useApiFetch("/students/import/apply", {
      method: "POST",
      body: importFormData(),
      timeout: 180_000,
      retry: false,
    });

    applyResult.value = data;
    previewData.value = null;
    toast.success("Roster import completed.");

    // New fields may have been created; refresh the mapping options and fill
    // counts without forcing the admin to re-upload the file.
    try {
      const registry = await useApiFetch("/students/fields", { retry: false });
      if (inspectData.value) inspectData.value.fields = registry;
    } catch {
      // The import already succeeded; a stale field summary is not fatal.
    }
  } catch (error) {
    toast.error(readApiError(error, "Could not import the CSV file."));
  } finally {
    isApplying.value = false;
  }
};

const csvCell = (value) => {
  const text = value == null ? "" : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const downloadBlob = (blob, fileName) => {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
};

const downloadErrorReport = (errors, fileName) => {
  if (!Array.isArray(errors) || errors.length === 0) return;

  const rows = [
    ["Row", "Matric", "Column", "Reason"],
    ...errors.map((error) => [
      error.rowNumber || "",
      error.matric || "",
      error.column || "",
      error.reason || "",
    ]),
  ];

  const csv = rows.map((row) => row.map(csvCell).join(",")).join("\n");
  downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), fileName);
};

let exportPreviewRequestId = 0;
let exportPreviewTimer = null;

const loadExportPreview = async () => {
  const requestId = ++exportPreviewRequestId;

  if (!selectedEventId.value) {
    exportPreview.value = null;
    isLoadingExportPreview.value = false;
    return;
  }

  isLoadingExportPreview.value = true;
  exportError.value = "";

  try {
    const query = new URLSearchParams({
      event_id: selectedEventId.value,
      criteria: exportCriteria.value,
    });
    const data = await useApiFetch(
      `/students/export/preview?${query.toString()}`,
      { retry: false },
    );

    if (requestId !== exportPreviewRequestId) return;
    exportPreview.value = data;
  } catch (error) {
    if (requestId !== exportPreviewRequestId) return;
    exportPreview.value = null;
    exportError.value =
      error?.data?.error || "Could not count students for this workbook.";
  } finally {
    if (requestId === exportPreviewRequestId) {
      isLoadingExportPreview.value = false;
    }
  }
};

watch([selectedEventId, exportCriteria], () => {
  exportPreviewRequestId += 1;
  exportPreview.value = null;
  exportError.value = "";
  isLoadingExportPreview.value = false;
  clearTimeout(exportPreviewTimer);

  if (!selectedEventId.value) return;

  exportPreviewTimer = setTimeout(loadExportPreview, 200);
});

watch([createMissing, overwrite], () => {
  if (previewData.value) previewData.value = null;
});

watch(
  mappingSelections,
  () => {
    if (previewData.value) previewData.value = null;
  },
  { deep: true },
);

watch(headerRow, () => {
  if (inspectData.value) resetInspection();
});

const downloadWorkbook = async () => {
  if (!selectedEventId.value || isExporting.value) return;

  isExporting.value = true;

  try {
    const query = new URLSearchParams({
      event_id: selectedEventId.value,
      criteria: exportCriteria.value,
    });

    const blob = await useApiFetch(
      `/students/export/workbook?${query.toString()}`,
      {
        responseType: "blob",
        timeout: 120_000,
        retry: false,
      },
    );

    const eventPart =
      (selectedEvent.value?.name || "event")
        .replace(/[^\w\s-]/g, "")
        .trim()
        .replace(/\s+/g, "_")
        .slice(0, 60) || "event";
    const criteriaPart =
      exportCriteria.value === "both"
        ? "signed_in_and_out"
        : exportCriteria.value === "in"
          ? "signed_in"
          : "signed_out";

    downloadBlob(blob, `attendance_${eventPart}_${criteriaPart}.xlsx`);
    toast.success("Attendance workbook downloaded.");
  } catch (error) {
    toast.error(
      error?.data?.error || "Could not generate the attendance workbook.",
    );
  } finally {
    isExporting.value = false;
  }
};

const firstQueryValue = (value) =>
  typeof value === "string" ? value : Array.isArray(value) ? value[0] : "";

onMounted(async () => {
  const requestedTab = firstQueryValue(route.query.tab);
  if (tabs.some((tab) => tab.id === requestedTab)) {
    activeTab.value = requestedTab;
  }

  const requestedEventId = firstQueryValue(route.query.event);

  await loadAllEvents();

  if (
    requestedEventId &&
    events.value.some((event) => event.id === requestedEventId)
  ) {
    selectedEventId.value = requestedEventId;
  } else if (events.value.length > 0 && !selectedEventId.value) {
    selectedEventId.value = events.value[0].id;
  }
});
</script>
