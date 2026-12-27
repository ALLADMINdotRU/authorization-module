import { useEffect, useRef, useState } from "react"
import type { Key, ReactNode } from "react"
import {
  Alert,
  Box,
  Button,
  LinearProgress,
  Pagination,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  Typography,
  useMediaQuery,
} from "@mui/material"
import AddRounded from "@mui/icons-material/AddRounded"
import InboxOutlined from "@mui/icons-material/InboxOutlined"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"
import { getApiErrorDetail, isForbiddenError } from "../../api/baseApi"
import type { Page, ListSort } from "../../api/types"
import { AccessDenied } from "../access-denied"
import { ListSortControls, SortableTableCell, useListSort } from "../list-sort"

export const useListPage = <Field extends string>(initial: Field) => {
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(20)
  const { sort, sortBy } = useListSort(initial, () => {
    setPage(1)
  })
  return { page, setPage, limit, setLimit, sort, sortBy }
}

type Column<Item, Field> = {
  field?: Field
  label: string
  width?: number | string
  render: (item: Item) => ReactNode
}

type Props<Item, Field extends string> = {
  title: string
  empty: string
  loadError: string
  query: {
    data?: Page<Item>
    currentData?: Page<Item>
    error?: object
    isFetching: boolean
    refetch: () => unknown
  }
  page: number
  setPage: (page: number) => void
  limit: number
  setLimit: (limit: number) => void
  sort?: ListSort<Field>
  sortLabels?: Record<Field, string>
  sortBy?: (field: Field, order?: ListSort<Field>["sort_order"]) => void
  createTo?: string
  toolbar?: ReactNode
  notice?: ReactNode
  busy?: boolean
  keyOf: (item: Item) => Key
  columns: Column<Item, Field>[]
  card: (item: Item) => ReactNode
  actions: (item: Item) => ReactNode
  actionsWidth?: number
}

const surface = { borderRadius: 3, boxShadow: "0 2px 6px rgba(24,36,58,0.03)" }

export function AdminList<Item, Field extends string>({
  query,
  title,
  empty,
  loadError,
  page,
  setPage,
  limit,
  setLimit,
  sort,
  sortLabels,
  sortBy,
  createTo,
  toolbar,
  notice,
  busy = false,
  keyOf,
  columns,
  card,
  actions,
  actionsWidth = 112,
}: Props<Item, Field>) {
  const { t } = useTranslation()
  const compact = useMediaQuery(theme => theme.breakpoints.down("md"))
  const tableRef = useRef<HTMLDivElement>(null)
  const { data, currentData, error, isFetching, refetch } = query
  const pages = Math.max(1, data?.pages ?? 1)
  const displayedPage = Math.min(page, pages)
  const firstItem = data?.items[0]
  const firstKey = firstItem && keyOf(firstItem)
  useEffect(() => {
    if (currentData && page > pages) setPage(pages)
  }, [currentData, page, pages, setPage])
  useEffect(() => {
    if (tableRef.current) tableRef.current.scrollTop = 0
  }, [page, limit, sort, firstKey])

  if (isForbiddenError(error)) return <AccessDenied />
  return (
    <Box sx={{ p: { xs: 1.5, sm: 3, lg: 3.5 } }}>
      {error && (
        <Alert
          severity="error"
          sx={{ mb: 2 }}
          action={
            <Button
              color="inherit"
              size="small"
              onClick={() => {
                void refetch()
              }}
            >
              {t("userForm.retry")}
            </Button>
          }
        >
          {getApiErrorDetail("data" in error ? error.data : undefined) ??
            loadError}
        </Alert>
      )}
      {notice}
      {data && (
        <Paper
          variant="outlined"
          sx={
            compact
              ? { border: 0, bgcolor: "transparent" }
              : {
                  ...surface,
                  overflow: "hidden",
                  display: "flex",
                  flexDirection: "column",
                  maxHeight: {
                    md: "max(420px, 100dvh - 120px)",
                    lg: "max(420px, 100dvh - 128px)",
                  },
                }
          }
        >
          <Box
            sx={{
              position: "relative",
              flexShrink: 0,
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: { xs: 1, sm: 1.5 },
              p: { xs: 1.5, sm: 2.25 },
              ...(compact
                ? {
                    ...surface,
                    border: 1,
                    borderColor: "divider",
                    bgcolor: "background.paper",
                    mb: 1.5,
                  }
                : {}),
            }}
          >
            {toolbar && (
              <Box sx={{ flex: { xs: "1 0 100%", sm: "1 1 0" }, minWidth: 0 }}>
                {toolbar}
              </Box>
            )}
            {sort && sortBy && sortLabels && (
              <Box
                sx={{
                  ml: "auto",
                  minWidth: 0,
                  flex: { xs: "1 1 132px", sm: "0 0 170px" },
                  "& .MuiTextField-root": { mb: 0, minWidth: 0, width: "100%" },
                  "& .MuiInputBase-root": { fontSize: "0.875rem", height: 40 },
                }}
              >
                <ListSortControls
                  fields={sortLabels}
                  sort={sort}
                  onSort={sortBy}
                />
              </Box>
            )}
            {createTo && (
              <Button
                component={Link}
                to={createTo}
                variant="contained"
                startIcon={<AddRounded />}
                sx={{ px: { xs: 1.5, sm: 2.25 } }}
              >
                {t("common.create")}
              </Button>
            )}
            {isFetching && (
              <LinearProgress
                aria-label={t("common.loading")}
                sx={{
                  position: "absolute",
                  bottom: 0,
                  left: 0,
                  right: 0,
                  height: 2,
                }}
              />
            )}
          </Box>
          {!error && data.total === 0 && !isFetching && (
            <Stack
              sx={{
                py: 6,
                gap: 1,
                alignItems: "center",
                color: "text.secondary",
              }}
            >
              <InboxOutlined sx={{ fontSize: 36 }} />
              <Typography>{empty}</Typography>
            </Stack>
          )}
          {!error &&
            data.items.length > 0 &&
            (compact ? (
              <Box
                aria-busy={isFetching || busy}
                sx={{
                  display: "grid",
                  gridTemplateColumns: {
                    xs: "minmax(0,1fr)",
                    sm: "repeat(2,minmax(0,1fr))",
                  },
                  gap: 1.5,
                }}
              >
                {data.items.map(item => (
                  <Stack
                    component="article"
                    key={keyOf(item)}
                    sx={{
                      bgcolor: "background.paper",
                      border: 1,
                      borderColor: "divider",
                      borderRadius: 3,
                      p: 2,
                      pb: 1,
                      minWidth: 0,
                      gap: 1.25,
                      overflowWrap: "anywhere",
                    }}
                  >
                    {card(item)}
                  </Stack>
                ))}
              </Box>
            ) : (
              <TableContainer
                ref={tableRef}
                sx={{ overflowY: "auto", scrollbarGutter: "stable" }}
              >
                <Table
                  stickyHeader
                  aria-label={title}
                  aria-busy={isFetching || busy}
                  sx={{
                    tableLayout: "fixed",
                    "& .MuiTableCell-root": {
                      px: 1.5,
                      py: 1.375,
                      overflowWrap: "anywhere",
                    },
                    "& .MuiTableCell-root:first-of-type": {
                      pl: 2.5,
                      fontVariantNumeric: "tabular-nums",
                    },
                    "& .MuiTableCell-root:last-of-type": {
                      pr: 2.5,
                      textAlign: "right",
                    },
                    "& tbody tr:last-child td": { borderBottom: 0 },
                    "& .MuiTableCell-head": {
                      bgcolor: "background.default",
                      whiteSpace: "nowrap",
                      borderTop: 1,
                      borderColor: "divider",
                    },
                  }}
                >
                  <TableHead>
                    <TableRow>
                      {columns.map(({ field, label, width }) =>
                        field && sort && sortBy ? (
                          <SortableTableCell
                            key={field}
                            field={field}
                            label={label}
                            width={width}
                            sort={sort}
                            onSort={sortBy}
                          />
                        ) : (
                          <TableCell key={label} width={width}>
                            {label}
                          </TableCell>
                        ),
                      )}
                      <TableCell width={actionsWidth}>
                        {t("common.actions")}
                      </TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {data.items.map(item => (
                      <TableRow key={keyOf(item)} hover>
                        {columns.map(({ field, label, render }) => (
                          <TableCell
                            key={field ?? label}
                            sx={
                              field === "id"
                                ? { color: "text.secondary" }
                                : undefined
                            }
                          >
                            {render(item)}
                          </TableCell>
                        ))}
                        <TableCell>{actions(item)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            ))}
          {!error &&
            data.total > 0 &&
            (compact ? (
              pages > 1 && (
                <Pagination
                  count={pages}
                  page={displayedPage}
                  siblingCount={0}
                  color="primary"
                  disabled={busy}
                  sx={{ mt: 2, "& ul": { justifyContent: "center" } }}
                  onChange={(_, value) => {
                    setPage(value)
                    window.scrollTo({ top: 0 })
                  }}
                />
              )
            ) : (
              <TablePagination
                component="div"
                count={data.total}
                page={displayedPage - 1}
                rowsPerPage={limit}
                rowsPerPageOptions={[10, 20, 50]}
                disabled={busy}
                sx={{ flexShrink: 0, borderTop: 1, borderColor: "divider" }}
                onPageChange={(_, next) => {
                  setPage(next + 1)
                }}
                onRowsPerPageChange={event => {
                  setLimit(Number(event.target.value))
                  setPage(1)
                }}
                labelRowsPerPage={t("common.rowsPerPage")}
                getItemAriaLabel={type =>
                  t(type === "next" ? "users.next" : "users.previous")
                }
                labelDisplayedRows={({ from, to, count }) =>
                  t("common.displayedRows", { from, to, count })
                }
              />
            ))}
        </Paper>
      )}
    </Box>
  )
}
