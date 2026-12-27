import AdminPanelSettingsOutlined from "@mui/icons-material/AdminPanelSettingsOutlined"
import DnsOutlined from "@mui/icons-material/DnsOutlined"
import PeopleOutlineRounded from "@mui/icons-material/PeopleOutlineRounded"
import GroupsOutlined from "@mui/icons-material/GroupsOutlined"

export const sections = [
  {
    title: "navigation.management",
    links: [
      {
        to: "/users",
        label: "navigation.users",
        description: "navigation.overview.users",
        Icon: PeopleOutlineRounded,
      },
      {
        to: "/groups",
        label: "navigation.groups",
        description: "navigation.overview.groups",
        Icon: GroupsOutlined,
      },
      {
        to: "/roles",
        label: "navigation.roles",
        description: "navigation.overview.roles",
        Icon: AdminPanelSettingsOutlined,
      },
    ],
  },
  {
    title: "navigation.integrations",
    links: [
      {
        to: "/ldap-servers",
        label: "navigation.ldapServers",
        description: "navigation.overview.ldapServers",
        Icon: DnsOutlined,
      },
    ],
  },
] as const
