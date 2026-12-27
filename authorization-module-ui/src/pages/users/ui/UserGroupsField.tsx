import GroupsOutlined from "@mui/icons-material/GroupsOutlined"
import { useTranslation } from "react-i18next"
import type { Group } from "../../../entities/user"
import { AssignmentPicker } from "../../../shared/ui/assignments"

type Props = {
  assigned: Group[]
  options?: Group[]
  error?: object
  onRetry: () => void
  selected: Set<number>
  onChange: (selection: Set<number>) => void
  disabled: boolean
  lockedIds?: Set<number>
  hint: string
}

export const UserGroupsField = ({
  assigned,
  options,
  error,
  onRetry,
  selected,
  onChange,
  disabled,
  lockedIds,
  hint,
}: Props) => {
  const { t } = useTranslation()
  const groups = new Map(
    [...(options ?? []), ...assigned].map(group => [group.id, group]),
  )
  const items = Array.from(groups.values())
  return (
    <AssignmentPicker<Group>
      title={t("userForm.groups")}
      icon={<GroupsOutlined />}
      hint={hint}
      options={items}
      total={items.length}
      loading={!options && !error}
      error={error}
      onRetry={onRetry}
      errorLabel={t("userForm.groupsLoadError")}
      emptyLabel={t("userForm.noGroups")}
      selected={Array.from(selected)
        .map(id => groups.get(id))
        .filter(group => group !== undefined)}
      onChange={next => {
        onChange(new Set(next.map(group => group.id)))
      }}
      disabled={disabled}
      lockedIds={lockedIds}
      describe={group => ({
        name: group.name,
        label: group.name,
        description: group.description,
        badge: group.is_builtin ? t("groups.builtin") : undefined,
      })}
    />
  )
}
