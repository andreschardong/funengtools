# Fixtures

| Files | Where they come from |
|---|---|
| `Net1.inp`, `Net2.inp`, `Net3.inp` | EPANET's own example networks, from `example-networks/` of [EPANET 2.2](https://github.com/OpenWaterAnalytics/EPANET/tree/v2.2) (commit `4d8d82d`), with LF line endings. MIT licence; the notice is in `THIRD_PARTY_NOTICES.md` |
| `zone.inp`, `saved.inp`, `dry.inp`, `lost.inp`, `halves.inp` | Written for these tests |
| the `.rpt` and `.out` files, and `zone.hyd` | Made of them by EPA's own `runepanet.exe` 2.2 for Windows, from `epanet2.2.zip` |

```sh
runepanet.exe zone.inp zone.rpt zone.out
```

The reports have LF line endings. `zone.hyd` was saved from `zone.inp` with the line `Hydraulics SAVE zone.hyd` in its
options. `halves.rpt` is from the 32-bit program, as all of them are; the 64-bit one prints eleven of its lines differently. For
EPA's run of `saved.inp`, the name of that file was first changed to `zone.hyd`, without its folder.
