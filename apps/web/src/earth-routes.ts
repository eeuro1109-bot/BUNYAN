export const earthRoutes = [
  {
    path: "/takeoff/compaction",
    label: [
      "حدل التربة والانتفاخ والانكماش",
      "Soil compaction, swell & shrinkage",
    ],
  },
  {
    path: "/takeoff/grading",
    label: ["تسوية الموقع والقطع والردم", "Site grading & cut and fill"],
  },
  {
    path: "/takeoff/subbase",
    label: ["الردم بالسبيس والحصى", "Subbase & gravel filling"],
  },
  {
    path: "/takeoff/imported",
    label: ["الردم بالتربة المستوردة", "Imported fill"],
  },
  {
    path: "/takeoff/underfloor",
    label: ["الردم تحت الأرضيات", "Underfloor backfilling"],
  },
  {
    path: "/takeoff/backfill",
    label: ["الردم حول الأسس", "Foundation backfilling"],
  },
  {
    path: "/takeoff/rock",
    label: ["الحفريات الصخرية", "Rock excavation"],
  },
  {
    path: "/takeoff/bulk",
    label: ["الحفريات العامة والكتلية", "General & bulk excavation"],
  },
  {
    path: "/takeoff/trench",
    label: ["حفريات الخنادق والأنابيب", "Trench & pipeline excavation"],
  },
  {
    path: "/takeoff/raft",
    label: ["حفريات الأسس الحصيرية", "Raft foundation excavation"],
  },
  {
    path: "/takeoff/strip",
    label: ["حفريات الأسس الشريطية", "Strip footing excavation"],
  },
  {
    path: "/takeoff/footings",
    label: ["حفريات الأسس المنفصلة", "Isolated footing excavation"],
  },
  {
    path: "/takeoff/topsoil",
    label: ["إزالة التربة السطحية", "Topsoil stripping"],
  },
] as const;
