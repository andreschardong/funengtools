# Results for the tests

All were written by `runepanet.exe` of EPA's EPANET 2.2.0 release for 64-bit Windows (`EPANET-2.2.0-win64.zip` on
USEPA/EPANET2.2 on GitHub), from the models in `../../model/fixtures`. Reports have LF line endings.

| Files | Model and what was changed in it for the run |
| --- | --- |
| Net1.out, Net1.rpt | Net1.inp with `Energy Yes`, `Nodes All` and `Links All` added to [REPORT], so that the report has tables to check the reader against. |
| Net2.out, Net2.rpt | Net2.inp as it is. |
| Net3.out, Net3.rpt | Net3.inp as it is. |
| valves.out, valves.rpt | valves.inp as it is. |
| range.out | valves.inp with `Statistic Range` added to [TIMES]. |
| short.out, short.rpt | valves.inp with `Demand Multiplier 12` and `Unbalanced Continue 10` added to [OPTIONS], for warnings. |
| refused.rpt | refused.inp as it is. The run stops while reading, so there is no .out file. |
