# Models for the tests

| File | From |
| --- | --- |
| Net1.inp, Net2.inp, Net3.inp | EPA's example networks, from `example-networks/` of the repository OpenWaterAnalytics/EPANET on GitHub (branch `dev`, commit 610d4eb), which carries EPA's examples. Unchanged but for LF line endings. |
| valves.inp | Written for these tests: a small network in SI units (L/s, kPa, Darcy-Weisbach) with a pump, a check valve, a closed pipe, and PRV, TCV, FCV and GPV valves. |
| refused.inp | valves.inp with the FCV next to the PRV, which EPANET refuses (error 220). |
