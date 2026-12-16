import { useEffect, useState } from "react"
import {
  Box,
  Button,
  Card,
  CardActions,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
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
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"
import {
  useDeleteGroupMutation,
  useListGroupsQuery,
} from "../../../entities/group"
import type { Group, GroupSortField } from "../../../entities/group"
import {
  getApiErrorDetail,
  isForbiddenError,
} from "../../../shared/api/baseApi"
import { AccessDenied } from "../../../shared/ui/access-denied"
import {
  ListProgress,
  ListSortControls,
  SortableTableCell,
  useListSort,
} from "../../../shared/ui/list-sort"

const tableFields = ["id", "name", "description", "is_builtin"] as const

type GroupActionsProps = {
  group: Group
  onDelete: (group: Group) => void
}

const GroupActions = ({ group, onDelete }: GroupActionsProps) => {
  const { t } = useTranslation()

  return (
    <Box sx={{ display: "flex", gap: 1, width: "100%" }}>
      <Button
        component={Link}
        to={`/groups/${String(group.id)}/edit`}
        size="small"
        variant="outlined"
      >
        {t("common.edit")}
      </Button>
      {!group.is_builtin && (
        <Button
          size="small"
          variant="outlined"
          color="error"
          onClick={() => {
            onDelete(group)
          }}
        >
          {t("common.delete")}
        </Button>
      )}
    </Box>
  )
}

export const GroupsPage = () => {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(20)
  const { sort, sortBy } = useListSort<GroupSortField>("id", () => {
    setPage(1)
  })
  const {
    data: lastData,
    currentData,
    error,
    isFetching,
  } = useListGroupsQuery({
    page,
    limit,
    ...sort,
  })
  const [deleteGroup, { isLoading: isDeleting }] = useDeleteGroupMutation()
  const [groupToDelete, setGroupToDelete] = useState<Group | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const data = error
    ? undefined
    : (currentData ?? (isFetching ? lastData : undefined))
  const groups = data?.items ?? []
  const total = data?.total ?? 0
  const totalPages = data?.pages ?? 0
  const isMobile = useMediaQuery(theme => theme.breakpoints.down("sm"))
  const sortLabels: Record<GroupSortField, string> = {
    id: "ID",
    name: t("groups.name"),
    description: t("groups.description"),
    is_builtin: t("groups.builtin"),
  }

  useEffect(() => {
    if (currentData && currentData.pages > 0 && page > currentData.pages) {
      setPage(currentData.pages)
    }
  }, [currentData, page])

  const openDeleteDialog = (group: Group) => {
    setDeleteError(null)
    setGroupToDelete(group)
  }

  const closeDeleteDialog = () => {
    setDeleteError(null)
    setGroupToDelete(null)
  }

  const handleDelete = async () => {
    if (!groupToDelete || groupToDelete.is_builtin) {
      return
    }
    setDeleteError(null)
    try {
      await deleteGroup(groupToDelete.id).unwrap()
      setGroupToDelete(null)
    } catch (error) {
      setDeleteError(
        getApiErrorDetail(
          typeof error === "object" && error !== null && "data" in error
            ? error.data
            : undefined,
        ) ?? t("groups.deleteError"),
      )
    }
  }

  if (isForbiddenError(error)) {
    return <AccessDenied />
  }

  return (
    <Box sx={{ p: 2 }}>
      {data && (
        <Box sx={{ mb: 2, display: "flex", justifyContent: "flex-end" }}>
          <Button component={Link} to="/groups/create" variant="contained">
            {t("common.create")}
          </Button>
        </Box>
      )}

      {data && isMobile && (
        <ListSortControls fields={sortLabels} sort={sort} onSort={sortBy} />
      )}
      <ListProgress isFetching={isFetching && data !== undefined} />

      {error && (
        <Typography color="error" sx={{ mb: 2 }}>
          {getApiErrorDetail("data" in error ? error.data : undefined) ??
            t("groups.loadError")}
        </Typography>
      )}

      {data && !isFetching && groups.length === 0 && (
        <Typography color="text.secondary">{t("groups.empty")}</Typography>
      )}

      {groups.length > 0 && isMobile && (
        <>
          <Stack
            spacing={1}
            aria-busy={isFetching}
            sx={{ maxHeight: "65vh", overflowY: "auto" }}
          >
            {groups.map(group => (
              <Card
                key={group.id}
                sx={{ flexShrink: 0, overflowWrap: "anywhere" }}
              >
                <CardContent>
                  <Typography variant="h6" component="div">
                    {group.name}
                  </Typography>
                  {group.is_builtin && (
                    <Chip size="small" label={t("groups.builtin")} />
                  )}
                  <Typography variant="body2" color="text.secondary">
                    {group.description ?? "—"}
                  </Typography>
                </CardContent>
                <CardActions>
                  <GroupActions group={group} onDelete={openDeleteDialog} />
                </CardActions>
              </Card>
            ))}
          </Stack>
          <Box sx={{ display: "flex", justifyContent: "center", mt: 2 }}>
            <Pagination
              count={totalPages}
              page={page}
              onChange={(_event, value) => {
                setPage(value)
              }}
              color="primary"
            />
          </Box>
        </>
      )}

      {!isMobile && groups.length > 0 && (
        <TableContainer
          component={Paper}
          sx={{ maxHeight: "65vh", overflow: "auto" }}
        >
          <Table stickyHeader size="small" aria-busy={isFetching}>
            <TableHead>
              <TableRow>
                {tableFields.map(field => (
                  <SortableTableCell
                    key={field}
                    field={field}
                    label={sortLabels[field]}
                    sort={sort}
                    onSort={sortBy}
                  />
                ))}
                <TableCell>{t("common.actions")}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {groups.map(group => (
                <TableRow key={group.id} hover>
                  <TableCell>{group.id}</TableCell>
                  <TableCell>{group.name}</TableCell>
                  <TableCell sx={{ overflowWrap: "anywhere" }}>
                    {group.description ?? "—"}
                  </TableCell>
                  <TableCell>
                    {group.is_builtin ? t("common.yes") : t("common.no")}
                  </TableCell>
                  <TableCell>
                    <GroupActions group={group} onDelete={openDeleteDialog} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {!isMobile && total > 0 && (
        <TablePagination
          component="div"
          count={total}
          page={page - 1}
          onPageChange={(_event, newPage) => {
            setPage(newPage + 1)
          }}
          rowsPerPage={limit}
          onRowsPerPageChange={event => {
            setLimit(Number.parseInt(event.target.value, 10))
            setPage(1)
          }}
          rowsPerPageOptions={[10, 20, 50]}
          labelRowsPerPage={t("common.rowsPerPage")}
          labelDisplayedRows={({ from, to, count }) =>
            t("common.displayedRows", { from, to, count })
          }
        />
      )}

      <Dialog
        open={groupToDelete !== null}
        onClose={isDeleting ? undefined : closeDeleteDialog}
      >
        <DialogTitle>{t("groups.deleteDialogTitle")}</DialogTitle>
        <DialogContent>
          <DialogContentText>
            {t("groups.deleteDialogBody", { name: groupToDelete?.name ?? "" })}
          </DialogContentText>
          {deleteError && (
            <Typography color="error" sx={{ mt: 1 }}>
              {deleteError}
            </Typography>
          )}
        </DialogContent>
        <DialogActions>
          <Button disabled={isDeleting} onClick={closeDeleteDialog}>
            {t("common.cancel")}
          </Button>
          <Button
            color="error"
            variant="contained"
            disabled={isDeleting}
            onClick={() => {
              void handleDelete()
            }}
          >
            {t("common.delete")}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
