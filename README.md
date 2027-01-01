# Fun Eng Tools

Small engineering calculators at [funengtools.com](https://funengtools.com). They open instantly, need no login and
show their formulas.

## What changed in that SWMM model?

[funengtools.com/what-changed-in-that-swmm-model](https://funengtools.com/what-changed-in-that-swmm-model/)

Two versions of an EPA SWMM 5 `.inp` file in, every difference out: what was added, removed, renamed or changed, by name
and with units. The files are read in the browser and never sent anywhere.

- A thing that SWMM spreads over several sections, such as a conduit with its shape and losses, is compared as one thing.
  Layout, comments, capitals and other ways to write the same number are no change.
- The page also lists what looks wrong, and says which of it stops SWMM. `src/compare/checks.test.ts` has a broken model
  for each check. EPA's SWMM 5.2.4 was run on every one of them, and it stops exactly where the page says so.

## Where does that SWMM model flood?

[swmm-web.funengtools.com](https://swmm-web.funengtools.com/)

Draw a drainage network on a map, or drop in an `.inp` file, and EPA's SWMM 5.2.4 runs it in the browser: which nodes
flood, which pipes run full and what reaches the outfalls, on the map and through time, with SWMM's own report and
results file to download. Junctions, outfalls, storage, pipes, pumps, orifices, weirs, outlets, subcatchments and rain
gauges are drawn, moved, renamed and removed on the map, and their numbers are typed in a form beside it. Every change
can be undone, SWMM runs again after it, and the model is saved as an `.inp` file that EPA's program opens. The model
and its data files never leave the visitor's computer.

From 1100 px of width the page is a desk, as high as the window, and the page itself does not scroll there: one bar at
the top has the file and the run, what SWMM found is at the left, the map in the middle and the form of what is
selected at the right. Each of those scrolls by itself when it is longer than the window. The tools of the map are one
row; where the row has no room for every name, the tools are pictures with the names in their tooltips. "Colour by" and
"Layers" (the streets and the drawings behind the map) are two buttons on the corner of the map, open one at a time;
what the marks on the map are is a line under it, and the wheel zooms the map. "How it works" opens the manual as a
sheet over the desk, and the line at the foot of the window has the notices. Under the map a drawer has seven tabs:
Chart, Profile, Table, Data, Audit, Versions and Report. A tab can be shut, share the height with the map (the bar
between them is dragged, or moved with the arrow keys) or have all of it; the table and the report open with all of it,
and "show it on the map" gives the map its half back. The tab and the heights stay in the browser (`swmm-web.dock`). A
window lower than 800 px starts with the drawer shut, and an open drawer there is at least as high as one chart while
the map keeps some 200 px. On a narrower screen there is no drawer and no sheet: the same parts come one under the
other, with the manual at the foot of the page, and the wheel scrolls the page (Ctrl and the wheel zoom the map). A
picture behind a closed tab is not drawn until the tab opens.

"Colour by", a box on the map (under it on a narrow screen), colours the links, the nodes and the subcatchments by a
number each: a result of the run (peak flow, velocity, how full, depth, water level, room under the rim, runoff) or a
number of the model (diameter, slope, length, roughness, invert, depth to the rim, area, impervious share). The numbers
fall into at most five classes: a few different values get a class each, many are split at edges of 1, 2 or 5 times a
power of ten with about as many parts in each, at zero when they are on both sides of it, and a percentage at fixed
edges. The classes come from the whole run, so with a time picked the map shows that time in the same colours. One hue
for each kind of part, light to dark on paper and the other way round in the dark, and a pipe is wider as well as
darker. The box lists each class with its count, and a part that gets its name on the map has the number beside it. The
peaks are SWMM's own, from its report. The choice stays in the browser (`swmm-web.colours`).

"Drawings behind it" lays the visitor's own files under the model: GeoJSON, a shapefile (.shp, with its .prj when it
has one), an ASCII DXF drawing, or a picture with its world file. The page reads them itself (`layers.ts`): no library,
and nothing is sent anywhere. They have to be in the coordinates of the model; a file in longitude and latitude is
carried over with the projection of the street map once the page knows what the model's coordinates are, and waits
until then. Of a DXF drawing the lines, polylines, circles, arcs, splines and points of model space are drawn, and the
texts, blocks, hatches and dimensions are counted and named as left out. A picture named in the model's `[BACKDROP]`
lies at the corners given there. An empty map fits itself to the drawing, so that a network can be drawn over it. The
layers last until the page is closed and never go into the .inp file. "Save the map" (`mapfile.ts`) writes every node,
link, subcatchment and rain gauge as GeoJSON with its kind, its name and every number that "Colour by" knows, in
longitude and latitude when the place of the model is known and in the model's own coordinates when it is not.

To see what a change does, a version of the model is kept beside the one on the map: "Keep this version", or "Compare
with a file" for a model on disk. Both are run, and the page says what is different in the model and in what SWMM made of
it: the nodes that flood now and the ones that no longer do, the pipes that run full now and the ones that no longer do,
the peak at each outfall and every number of SWMM's summary that moved, on the map, in the chart (the version before as
dashed lines) and in tables.

"Every part in a table" lists all the junctions, pipes, subcatchments or any other kind of part, a row each, with the
numbers of the form beside the map. A number is changed where it stands. Rows that are ticked get one value together, or
have a number added to theirs or multiplied: every invert down by 0.3 m, every roughness to 0.013. The table can be
searched by name and sorted by a column, shows 50 rows at a time, and a change to all of them is one step for Undo.

"Several", a tool beside Select, takes more than one part at a time: a tap adds a part or lets it go, and a box dragged
on the map takes the nodes in it, the links with both ends in it and the subcatchments with every corner in it
(`group.ts`). With a mouse, Shift and a click or a drag do the same without the tool; with the keyboard, Enter at the
cross does. The parts get a ring each on the map, in three paths however many they are. The panel counts them by kind,
opens the table with exactly those rows ticked ("Only the ticked rows"), deletes them in one pass through the file
(`removeMany` in `src/swmm/edit/objects.ts`, one step for Undo) or lets go of them. "Show them on the map" in the table
goes the other way: the ticked rows become the group on the map, brought into view.

Pipes have three tools (`src/swmm/edit/pipes.ts`). A pipe is made two at a distance from its start: the new junction
sits on the line of the pipe, so both halves keep its slope, and its ground lies between the ground of the two ends.
The first half keeps the name, the loss at the entry and the bends before the junction; the second takes the loss at
the exit and the bends after it, and the loss along the pipe is counted once. A junction with two pipes and nothing
else can go, and the two are one pipe with the name, the size and the roughness of the upper one; what the two did not
have alike is said, and a junction that a subcatchment drains to, that has an inflow or that a control rule names
stays. Offsets are read as SWMM reads them, as heights or as levels (LINK_OFFSETS). The tests ask the engine: a pipe
that is split and joined again gives the report it gave before, and the same split gives the same report whether the
file says heights or levels. Several pipes taken together can have their lengths from the map, along their bends.

The bends of a link and the corners of a subcatchment can be taken hold of on the map (`src/swmm/edit/handles.ts`). The
selected link shows its bends as squares and, on every stretch with room for it, a small ring: dragging a square moves
the bend, dragging a ring makes one. A bend that is left on the straight line between its neighbours bends nothing and
is taken out, which is how one is removed; the button "Straighten it" in the link's form takes them all, with no
mouse. A selected outline has the same squares and rings for its corners, keeps at least three of them, and has a ring
with a cross in its middle that moves all of it. With lengths and areas taken from the map, a pipe is measured again
along its bends and a subcatchment by its outline.

A pipe can be given a slope (`src/swmm/edit/slopes.ts`). Its start stays where it is, and one of two things moves:
the end of the pipe, up or down in its node, or the node at its end, which keeps its rim and takes every link that
sits on its bottom with it. The first is refused where the end would go under the bottom of the node; the second says
which other pipes have another slope afterwards, and which run uphill for it. A slope is SWMM's (`link.c`): the
length of a pipe is its length along the slope, so a pipe 100 m long that falls 30 m has 31.45% and not 30%. The
form's own Slope, the capacity under it and the map's colours by slope use the same rule, and the tests read the
slope back from SWMM's table of the links.

Round pipes can be sized from a run (`src/swmm/edit/sizing.ts`, the form in `src/swmm/app/sizing.ts`), one pipe or
the round ones among several taken together. SWMM's Link Flow Summary gives the peak of each pipe as a share of its
full flow. A round pipe at one slope carries with the power 8/3 of its diameter (Manning), so the diameter that
brings the share down to a limit is `d * (share / limit) ** (3 / 8)`, and the pipe gets the next size up on a list of
diameters as pipe is sold (millimetres or inches, editable). Then SWMM runs again, since a pipe that no longer holds
water back sends more of it downstream, and so on until no pipe changes, with twelve runs as the limit. A pipe gets
smaller only when that is asked for, and only in the first step: after it sizes only go up, so the loop ends. By
default no pipe ends up smaller than the largest round pipe that runs into the node where it starts. The whole sizing
is one Undo step, it can be stopped, and it changes nothing when the model was changed under it or SWMM refused a
model on the way. A pipe that would need more than the largest size of the list keeps its size and is named. Force
mains and other shapes are left alone. The tests let SWMM judge the result: every sized pipe
at or under the limit, none smaller than it was, and the example's flooding gone.

The page can also look for the cheapest way to stop the flooding (`src/swmm/edit/cheapest.ts`, the form in
`src/swmm/app/cheapest.ts`): which round pipes to lay larger and where to build a storage tank, for the whole model or
for the pipes taken together. Sizing each pipe for its own peak makes many pipes larger that never had to be, since a
pipe may well run full as long as no node floods. Here SWMM is the judge of the whole: a design holds when SWMM's
report has no flooding under the storm of the model with a margin on top, 20% more rain unless said otherwise, and when
its water adds up to within two percent more than the model's own error. The price of a design comes from the user's
own list: a price for each size of pipe by its length, a share more for depth, and a tank by its volume. The numbers
that the page starts with are rough guesses, and the user's stay in the browser (`swmm-web.prices`). A number is read
as money is written, so 100,000 is a hundred thousand.

The search starts from the sizes of the tool above and from designs built up where the water comes out. It takes out of
them whatever SWMM shows can go, then tears up a stretch of the best one or moves water from one tank to another, mends
it another way, and keeps what comes out cheaper. Where nothing new comes of that for a while it goes on from another
design, until its minutes are over, it is stopped, or there is nothing left to try. A search of the same model and the
same pipes begins with the answers of the one before, and runs again each of them that is a design under its prices and
rules. Where those are the same as before, what the two found is taken together (`joined`): it ends no dearer than they
were, also where it was stopped before it had run them all again, and its runs count on. Under other prices or rules a
search that has an answer takes the place of the one before. One that has none takes the answers before away only where
it has a verdict of its own: SWMM got through each of them that it ran again, and through one design at the least or to
the end of the search. Stopped or broken off before that, it leaves them where they are, and the page says beside them
what it came to. A search of other pipes that comes to nothing leaves them too: the page keeps the answers of one
search. The page says of each search whether it was still finding cheaper designs when it stopped, and that it came to
its end only where SWMM got through every run. A search is a search of one model: it ends when the model changes, and
one that has no answer by then takes none away. What it had found, or else the answers from before it, are shown again
when Undo or Redo takes the model back to what it was. A few engines stay loaded for it (`startEngines` in
`src/swmm/engine/run.ts`): one for each core but one, eight at the most, and three for a model of more than 5,000
pipes. A new pipe is on the price list, keeps the cover that was asked for under the rim at both ends, since SWMM would
otherwise raise the rim to its top and the flooding would be gone on paper only, and by default runs into no smaller
round pipe. A node without a depth in the file has the top of its highest pipe for a rim in SWMM, so no pipe there gets
higher than that one, and the page names the nodes that keep a pipe as it is that way: those at its own ends, and those
further down that keep a pipe that it runs into from growing with it. A pipe that is as large as a size of the list
stays in the ground, however the file rounds its diameter: 10 inches are 0.8333 ft in a file. A tank is the junction
made a storage node with a curve of its own: its volume lies between the rim and the top of the pipe that leaves, and
starts no lower than a fifth of the depth of the manhole and no higher than seven tenths of it. Tanks are for models
with the dynamic wave, where water backs up into them. The rain is raised by multiplying the readings of the storm:
SWMM's own monthly factor (`[ADJUSTMENTS]`) leaves out the first two readings of a gauge, which SWMM reads before it
looks at the factor, so it is used only where the rain comes from a file. The cheapest design stands just where it
holds, and there the same engine built by another compiler can find a few seconds of flooding where this one finds
none. So a design has to hold one percent more rain than was asked for, and one that is kept has to hold what was asked
for and two percent less too.

Water that no longer comes out of a node gets to the outfall, and larger pipes bring it there faster. So the user can
say by how much the peak at an outfall may rise, and then a design holds only if every outfall keeps to that, each
against its own peak as the model is under the same rain. Where SWMM does not get through the model as it is with the
one percent more, at a second try either, its peaks under the rain that was asked for stand in, and the search has no
verdict on the answers of a search before. Two peaks are compared as closely as SWMM prints them: to two decimals, and
to three where the flow is in CMS or MGD. One step of that passes, since two peaks that are next to the same can be
printed a step apart. A design that is dry and sends too much down gets some of its new pipes smaller again, and tanks
where the water then comes out. A tank here has no throttle, so it holds water back only while the pipe below it runs
full, and on some models no design gets under a small limit. Then the search works its way toward the limit for as long
as it gets nearer, and the page says by how much the best dry design is over it. Without a limit the page still says
what each answer does to the outfalls, and points at the limit where a peak rises by more than 5%.

The answers are the cheapest design, and the cheapest with pipes alone where the first has a tank. Where pipes alone
did not hold, the page names the nodes that still flood in the design that came nearest. Each answer says its price,
its parts, what it does to the peak at the outfalls and which of several outfalls gets the most more, and what floods
with 20 points more rain than was asked for: a cheaper design has less to spare. The answers are shown in the form of
the pipes that were searched, and a form of other pipes says where they are. Where SWMM did not get through some of the
runs, the page says how many and what SWMM said. Where no design held, it advises only what could help: tanks where a
junction is deep enough for one, and less cover where that would give a pipe a larger size. The model stays as it is
until one is used, which is one Undo step. The search proves nothing. There may be a cheaper design that it did not
come upon, two searches from nothing can end with different ones, most of all on a large model in a few minutes, and it
knows nothing of the ground, of other utilities, or of what is downstream beyond the peak at the outfalls. The tests
run SWMM on the files that answers leave, with the margin on the rain. For most of them they also go over the rules for
the pipes once more from the file, and for one search they run the answers with the rain itself.

The Audit tab is a second look at the model (`src/swmm/edit/audit.ts`, `src/swmm/app/audit.ts`), made from the file
before SWMM runs. It has a list for each kind of finding. First what SWMM would stop at: what the page's own forms
mark, a line of a time series, a curve or a pattern that it cannot read, a rain gauge that does not go with its series,
a control rule that names a part which is gone, an outfall with more than one link, and under a kinematic wave or
steady flow a pipe that runs uphill, a junction with two ways out and an orifice, weir or outlet that leaves a node
which is no storage. Then what SWMM runs with and gets wrong without a word, such as an evaporation that shares its
time series, a unit hydrograph whose rain stands still, a control rule that it takes for something else or a date that
it takes for a time. Then what it runs with and warns of: a flat pipe (warning 04), a pipe below MIN_SLOPE (05), a pipe
that falls more than it is long (08), an end below the bottom of its node (03), a rim below the top of a link (02) and
an opening below the node it leads to (10). Then what SWMM runs with and has no word for: a pipe that runs uphill under
the dynamic wave, a round pipe smaller than one that runs into it, a node that nothing leaves or that has no link, a
subcatchment with no width or no slope, snow packs with no air temperature, a build-up with no dry days before the run,
a pattern for the drying ground that is not of twelve months, a control rule with nothing to do, and gauges, tables,
aquifers, snow packs, LID controls and unit hydrographs that nothing uses. Under a kinematic wave SWMM takes the water
at a node that nothing leaves out of the model, as at an outfall, and reports it as outflow; the audit says where. A
line with a part has a button that shows it on the map.

The six warnings are worked out as SWMM works them out (`link.c`, `node.c`): in feet, with its least fall of 0.001 ft,
and with its two ways of turning a length into feet, a division for round shapes and a product for the rest, which
differ in the last digit. That is why a manhole 0.375 m deep with a 0.375 m pipe gets SWMM's warning 02, and why the
audit says so beforehand. The tests ask the engine: for each case its report must name the same parts for the same
warnings, and for what SWMM is silent about they read its numbers (no runoff from ground with no width, outflow that
the outfall never saw). After a run the audit adds what only a run shows: the warnings that the file did not give
away, a balance of runoff, routing or groundwater that is 5% off or more, and 5% or more of the routing steps left
without an answer.

The chart draws a group as lines in one picture (`together.ts`): a strip for each kind of part among them, with a menu
for what is drawn of it (flow, velocity or how full; depth, water level or room under the rim; runoff), and a line for
each part, up to eight of a kind. The eight colours are a fixed order that keeps neighbours apart for eyes that mix red
and green, in light and dark, and a colour stays with its part while the part is in the chart. Beside each name is its
number of the whole run, or of the time under the pointer; a name makes its line stand out. The page names the parts
that have no line and says why.

The chart can show a stretch of the run and no more (`span.ts` has the arithmetic, `chart.ts` draws it). Its buttons
halve and double the time on the paper, move it earlier and later, and bring the whole run back; a pull of the mouse
across the chart takes the stretch under it, Ctrl with the wheel looks closer about the time under the pointer, and
with the keyboard in the chart `+`, `-` and `0` do the same while the stretch follows the time that the arrow keys
read. The scale of each strip is for what is on the paper, a look gets no closer than three report steps, and the axis
ticks by seconds where the steps are that short. The stretch belongs to the report times of a run, so it stays when
the model runs again and goes when another model, or other dates, take its place.

Measured values go beside the computed ones (`measured.ts`). "Add measured values" in the chart reads the calibration
files of EPA SWMM (user's manual, section 11.5: a part's name on a line of its own, then the date or the whole days
since the start of the run, the time and the value on each line; a semicolon starts a comment), and plain tables of
date, time and value, which go to the part that the chart shows. A file is of one thing, as in SWMM: flow, depth or
velocity in a link, depth, lateral inflow or flooding at a node, runoff of a subcatchment; the page guesses which from
the kind of part that the names are, and a menu corrects it. The values are drawn as dots in the strip of what they
are of, and a table under the chart gives the peaks, their times, the volumes, Nash–Sutcliffe and the root mean square
error, with the run read at the times of the measurements on a straight line between two report times (`fitOf`). They
stay until the page is closed and are not written into the .inp file.

The Data tab (`src/swmm/app/data.ts`) has what a model keeps under a name of its own, and a menu says which it shows:
time series, curves, patterns, transects or the control rules. A table is its name, its kind, its numbers as lines of
text and a picture of them (`src/swmm/edit/named.ts`). The places where a line of the file names a table are the places
where SWMM 5.2 looks one up (every `project_findObject` for a series, a curve or a pattern in its source), and the
tests ask the engine about each of the twenty-six: with another name in its own section alone the run stops, and with
another name through the page it runs as before, because the name goes to every line that uses it, the rules among
them. A table that is still used is not removed, and the page says what uses it. The times of a series and the first
numbers of a curve go up (`table_validate` in `table.c`), which the forms of a rain gauge and of a pond now refuse as
well. The curve of a shape has rules of its own, and SWMM keeps to them whether a pipe has the shape or not
(`shape.c`).

The lines of a time series are read word for word as SWMM reads them (`readSeries` in `src/compare/rain.ts`, after
`table_readTimeseries` in `table.c`), and that is not as a person does. A date has its month first: 13/06/2026 is none,
and SWMM takes it for a time of 13 hours. It stops at the clock time that comes after it, and with the value straight
after it runs on. 07/01/26 is a day of the year 26, and 1:00PM is 1:00. A number ends at the first letter beyond ASCII:
5° is 5, but −5 with the minus sign of a printed text is 0. A time counts from the midnight of the last date before it,
and with none from the start of the run. Of a line SWMM reads forty words and says nothing of the others, and it takes
no more than 1,023 bytes at once: the rest is a line of its own to it, at which it stops, or which gives readings to a
series that nobody made, or which begins another section with the lines below. The page says these things at the table
and in the audit, and also what SWMM stops at in a line, whether anything uses the table or not. The tests put the
series to the engine as the inflow at a node and compare what comes in there through the run. What is typed or pasted
has to be a plain date and a plain time. What was read stays for as long as the lines of its section do (`onceIn` in
`src/swmm/edit/doc.ts`), so that a series of a hundred thousand readings is not read again after every change to a
pipe.

A transect is the fourth kind of table (`src/swmm/edit/transects.ts`): the cross-section of a channel in the HEC-2
lines of [TRANSECTS], with its ground as text and as a picture, the roughness of the channel and of the two banks, and
where the banks are. A pipe takes one as its shape, and the shape "Irregular" makes a first ditch where the model has
none. The lines are read as SWMM 5.2 reads them (`transect.c`, `input.c`), and the tests ask the engine about three
places where that is not what one would think. The three factors of an X1 line are its eighth, ninth and tenth word,
one before where the manual's format has them. A transect is worked out when the next NC line comes, and the roughness
of a channel that is longer than its banks stays multiplied by the root of that factor, so an NC line with 0 for the
channel after it does not mean the number of the file. And the last transect is worked out when the next section
begins, so a file that ends with [TRANSECTS] stops with errors 113 and 119: the page says so, and its first change
moves the section up. When a transect changes, the section is written in the layout of EPA's own program, with an NC
line before every transect, and the run keeps every number it had.

The LID controls are a part of the Data tab with a form of its own (`src/swmm/edit/lids.ts`,
`src/swmm/app/lids.ts`): a control by its kind and its layers ([LID_CONTROLS]), a picture of the layers as thick as they
are, and the subcatchments that have it ([LID_USAGE]). Both sections are read as `lid.c` reads them: a line by the word
that its second word begins with, DRAINMAT before DRAIN, and the checks of `validateLidProc` and `validateLidGroup` in
words, which the tests put to the engine one by one. One of them is not what the manual says: a rain barrel does not
use the void ratio of its storage, and SWMM stops all the same when it is 0. Another kind keeps the layers that both
kinds have and gets the others as a new control has them, so each of the eight runs as it stands. A change that would
make SWMM stop is not written, a control that was wrong in the file is mended a number at a time, and a control is
removed once no subcatchment has it. The lines of what a control takes out of the water (REMOVALS) are kept as they are.

Pollutants and land uses are two more parts of the Data tab (`src/swmm/edit/quality.ts`, `src/swmm/app/quality.ts`): a
pollutant by where it comes from and what becomes of it ([POLLUTANTS]), a land use by its street sweeping ([LANDUSES])
and by how each pollutant builds up on it and is washed off ([BUILDUP], [WASHOFF]). The form of a subcatchment has
how much of it is of each land use ([COVERAGES]) and what lies on it at the start ([LOADINGS]), and the chart of a
part has a strip for each pollutant of the run. The lines are read as `landuse.c` and `subcatch.c` read them, and the
tests put each thing that SWMM stops at to the engine. Some of it is looser than one would think: a unit is known by
its beginning, a build-up line of two words is read as nothing, the pollutant that another comes with counts only when
its share follows, and the shares of a subcatchment can come to more than all of it, which the page does not write.
With a way of building up, SWMM washes off no more than has built up, at one concentration too: a run with no dry
days before it and no load at the start washes nothing off. So the model's own form has the dry days (DRY_DAYS) once
there is a pollutant, and the land-use form says when they are 0. A
new name goes to every line that names a pollutant, and into the formula of a treatment as SWMM's parser reads it:
the name for the concentration, R_ and the name for what is removed. A pollutant that another line still names is not
removed. Treatment and the pollutants of a node's inflows have no form yet and stay as the file has them.

Aquifers are one more part of the Data tab (`src/swmm/edit/groundwater.ts`, `src/swmm/app/groundwater.ts`), and the
form of a subcatchment has the aquifer that it sits on, the node that its groundwater goes to and the numbers of the
flow ([AQUIFERS], [GROUNDWATER]). The lines are read as `gwater.c` reads them: thirteen words for an aquifer and eleven
for a subcatchment, stars for what is left to the aquifer, the last line of a subcatchment in place of an earlier one,
and one error number for eleven different things wrong with a soil, which the page tells apart. Two things in the code
are not what one would take from the manual. The coefficients of the flow count in m³/s for each hectare (cfs for each
acre) whatever the flow unit of the model: a test asks the engine. And the tension slope is divided by the factor for
feet and metres, not by the one for inches and millimetres: that is how `gwater.c` reads it, and the manual says inches
or mm. The model's own form has the evaporation. A formula of [GWF] is kept as the file has it, and the form says when
one takes the place of the numbers.

Snow packs are one more part of the Data tab (`src/swmm/edit/snow.ts`, `src/swmm/app/snow.ts`): the melt on the plowed
part of the paved ground, on the rest of it and on the open ground, where the plow takes the snow ([SNOWPACKS]), and
the air of the model, which is the series that its temperature follows and the six numbers of the SNOWMELT line
([TEMPERATURE]). The form of a subcatchment has its snow pack, the ninth word of its line. The lines are read as
`snow.c` and `climate.c` read them: a keyword by its beginning, a later line for one kind of ground in place of an
earlier one, one error number for four different things wrong with a pack, which the page tells apart. Where the file
has no SNOWMELT line the form shows what `project.c` sets, and that is 40 degrees of latitude where the manual says 50.
One thing in `snow.c` is a trap. A part of the plowed snow can go to another subcatchment, and the code does not ask
whether the line names one: with none it reads the subcatchment before the first, which is memory that belongs to
something else. The page never writes that, and says so where a file has it. Wind speeds, a climate file and the
areal depletion curves have no form and stay as the file has them.

Unit hydrographs are one more part of the Data tab (`src/swmm/edit/rdii.ts`, `src/swmm/app/rdii.ts`): the rain that
leaks into a sewer, which SWMM calls RDII. One is a rain gauge and up to three responses, each R, T, K and the three
numbers of the rain that is lost first ([HYDROGRAPHS]), for all months or for a month of its own, and the form of a
node has the unit hydrograph that it takes water by and the area whose rain that is ([RDII]). The lines are read as
`rdii.c` reads them: a later line in place of an earlier one, a line for all months in place of every month's own, the
three responses on one line as SWMM wrote them before 5.0.014, and the first gauge of the model where no line names
one. SWMM checks the numbers only when it works rain into inflow, which is when a node takes some, the file says
neither IGNORE_RAINFALL nor IGNORE_RDII and no file gives the inflow ready made, so the page says "SWMM would stop"
only then, and refuses a number that would stop it either way. A change is made on the line that the number stands on,
and its comment stays, as every other line does. A new line for all months goes above the lines of the months, whose
place it would take below them, and a response that goes takes along the earlier lines that SWMM would then read
instead. A line that SWMM cannot read stays until a button takes it out. The report reader (`results/report.ts`) takes
the volume that leaked in and its share of the rain from the report, and the chart of the whole model has them among
its numbers.

SWMM runs with six things in a unit hydrograph and has no word for them, so the page says them, and the tests ask the
engine for each. A response with a share and no time to its peak, or one that goes on for longer than SWMM can count,
is left out. One with a K below 0 is broken off before its peak and brings less than its share. The share of the rain
is counted after what is lost first. A response is added up in steps, of the wet step of the run or of the shortest
rise or fall where that is less, so one that is short beside them brings more or less than its R (`getUnitHydConvol` in
`rdii.c`): the page does the same sum and says what comes of it. The rain is looked at once in every wet step and taken
for the whole of it (`getRainfall`). SWMM cuts that step to the time between the readings of a gauge with a time
series, and not for a gauge that reads a file, so readings that are closer together than the step are passed over or
count for too long, and the page says which step would fit (`roughRain` in `src/swmm/edit/gauges.ts`). What it does not
say yet: in a run that starts at 8:00, for one, SWMM takes some readings twice and leaves out as many, by the last
digit of a date. And the rain of a gauge that nothing uses stands still all through a run (`gage_setState`), where a
unit hydrograph counts as a use only with a line for its gauge, and only below the line of the gauge itself (`isUsed`
in `rdii.c` and `gage.c`). The form writes that line, and a change puts the section below the gauges where it matters.

A rain gauge that comes into use is one that SWMM checks, and it passes over the others (`gage_validate` in `gage.c`,
`src/swmm/edit/gauges.ts`). Two gauges on one time series need the same form of rain (error 157), the series of a gauge
is nothing else (158), and the time between the readings of a gauge is no longer than the least between those of its
series (159). The audit and the form of the gauge say so. A new unit hydrograph answers to a gauge that is in use
already, where the model has one, and a change to a unit hydrograph that would have SWMM stop at a gauge that it passed
over before is refused with the reason. The first gauge of a model has the time between its readings from its series.

The evaporation is a group of the model's own form (`src/swmm/edit/evaporation.ts`): a steady rate, twelve rates by the
month or a time series ([EVAPORATION] CONSTANT, MONTHLY, TIMESERIES), whether anything evaporates from the surface
while it rains (DRY_ONLY) and the monthly pattern by which the ground dries (RECOVERY). The lines are read as
`climate.c` reads them: a keyword by its beginning, a later way in place of an earlier one, and the two ways that need
a climate file shown where the file has one and not offered otherwise. A change is one line of the file, and its
comment stays. From one way to another the page keeps the rates that the run has: a month's rate becomes a series with
a reading for each month of the run, and a series becomes its mean. Rates that stand in a file it does not read, and
the form says that any other way begins at 0 then.

SWMM runs with four things in an evaporation that follows a time series, or goes below 0, and gets them wrong without a
word. Under way a reading holds from its time until the next one, but at the start SWMM does not look back for the
reading that holds then (`climate_initState`): it begins with the first of the series, or the first from the day of the
start on, so that a series with one reading a month can give a whole run the rate of two months before. A series keeps
one place for everything that follows it (`thisEntry` in `table.c`), so an inflow, an outfall or an unused gauge on the
series of the evaporation moves it on for both. What the file adds by the month ([ADJUSTMENTS]) is added again at every
step. And a rate below 0 makes water. `ratesBy` goes through the readings as the engine does, the tests hold the two
side by side, the audit names all four, and the form says the first of them under the readings and makes none of the
others. Readings that stand in a file are not checked: the form says at the name of the file what to look for in it.
The report reader takes what evaporated from the surface and from the aquifers (depths) and from ponds and open
channels (a volume), each from its own balance: with a runoff that comes from a file that of the runoff is not there,
and the first line of evaporation in the report is another's (`balanceIn` in `results/report.ts`).

The forms of the Data tab are drawn again one frame after a change, and by then the keyboard can be in the next field
with half a number typed. `typingOf` and `retype` (`src/shared/dom.ts`) carry that typing and its selection over to the
new field. The browsers differ here: Chrome reports a change for a field that leaves the page with typing in it, and
Firefox and Safari report none, and none of them reports a change for a value that script has put into a field. So the
change of the leaving field is kept quiet in all of them, and the new field says its change itself when the keyboard
leaves it. The browser test of the LID controls sets this up on purpose, because by the clock it happens once in a few
runs.

The form of a junction, a pond or a divider has the water that comes in by itself (`comingIn` in
`src/swmm/edit/fields.ts`): the steady inflow of [DWF] with a menu for each kind of pattern that the model has, and an
inflow that follows a time series ([INFLOWS]) with what each reading is multiplied by. SWMM stops when the series of a
rain gauge is used by anything else (`gage_validate` in `gage.c`), and the evaporation needs a series of its own, so
`seriesFor` offers a gauge, the evaporation and everything else only the series that nothing of another sort uses. One
that a file shares all the same is shown with what else it is. The table of all parts has the same fields as columns.

Control rules have a form (`src/swmm/edit/rules.ts`, `src/swmm/app/rules.ts`): the Data tab shows each rule as its
conditions, what it does and what it does otherwise, with a menu for the kind of thing, its name, what is asked of it
and the comparison. The rules are read the way SWMM 5.2 reads them (`controls.c`: a word is a keyword when it begins
with the keyword's letters, in the engine's order), and the tests ask the engine itself about some two hundred clauses:
the page marks a clause exactly where SWMM stops. A change is one line of the file, so the notes and the spacing of
every other line stay; what SWMM would stop at is said under the clause and goes nowhere. A new kind of thing takes the
rest of its clause along (`fitCondition`, `fitAction`), so one change never leaves a rule that stops the run. Named
values, formulas and notes are written in "The rules as text", which is the whole section as EPA's own program shows
it.

SWMM stops at a rule that names a part which the model does not have. So the page says which rules and named values
still name a part when it is removed (`stillNamed`), the audit has each line that SWMM would stop at, and the clause
keeps the rest of its fields until another name is picked. SWMM knows a pump or a gate only below its own section of
the file, so any change to the rules moves them below it. A blank that does not break, as text from a web page often
has it, is a letter to SWMM, and nobody can see it: where such blanks stop a rule, the page says between which words
the first one is.

Some rules are something else to SWMM than they say, and it runs with them without a word. The rain of a gauge that no
subcatchment and no unit hydrograph uses is 0 for a rule. SWMM leaves out what stands behind a value, so 10:00 PM is
ten in the morning, 30 min are 30 hours, and 20 mm of water are 20 m. A word that begins with the name of a named value
is that value, what stands beside the rain of 15 hours is a time, and the velocity in an orifice is never there to
compare. A formula, or the brackets in it, ends at the first sign that SWMM does not know (`src/swmm/edit/formula.ts`
goes through one step by step, as `mathexpr.c` does). The form and the audit say so, and the tests run such rules
beside the ones that are meant: one of the two acts, and the other does not.

"Streets behind it" lays a street map under the model. A SWMM file has no word for where on Earth it is, so the visitor
says what the coordinates are: longitude and latitude, UTM, or the MTM zones of Canada. An empty map can start at a
latitude and longitude, and what is drawn there gets the UTM coordinates of the place. The pictures are OpenStreetMap's
standard tiles, fetched from its servers only after that choice; the model itself never leaves the browser.

Up to six versions are kept, each under a name: "The versions side by side" is a table of them and of the model on the
map, with the flood volume, the pipes that ran full and what left at the outfalls. One of them is the one that the page
compares with, any of them can be put back on the map, and they stay in the browser (`swmm-web.versions`) with the model.

"The pipes from the side" is a profile: one run of pipes with the ground over it and the water in it, at any report time
or played through the run, and the highest that the water got as a line (of the version before too, when there is one).
It opens on the run through the worst flood, from the top of the longest branch above it down to the outfall; the two
ends can be picked, and a part selected on the map can be made part of it.

The map shows what the whole run did, or one time of it: how full every pipe is (thicker for fuller) and where water
comes out just then, with a sentence that counts both. One time is shared by the map, the profile and a dotted line in
the chart; it is set by either slider, by Play or by a click in the chart.

- The file is edited as text, line by line (`src/swmm/edit/doc.ts`): a change rewrites the lines it is about and
  nothing else, so comments, column widths and the sections that the page has no form for come back as they were.

- The run of pipes of a profile is found in `src/swmm/app/route.ts` (what joins what comes from the model, heights and
  lengths from the results file) and drawn in `profile.ts`. The highest water is the larger of the report's number and
  of what the results file has: the report knows what happened between two report times.
- The water of one time on the map is read in `src/swmm/app/wet.ts`, a whole record of the results file at once, and
  put into a map that is already drawn (`fill` in `map.ts`): a model of thousands of pipes plays without drawing the
  map again. Play goes by the clock, so a slow screen leaves times out and does not take longer.
- The street map is in `src/swmm/app/place.ts`: its own Transverse Mercator (Krüger's series on GRS80), which gives
  the numbers of PROJ to the millimetre for 13 places in its tests. Every tile is laid over its own part of the model's
  map with a matrix, so nothing is projected again while the map moves, and the grid's lean against north shows as a
  small turn of the streets. At most 40 tiles are on the page. What a file's coordinates are is kept in the browser by
  the file's name (`swmm-web.places`), and with a model that is kept between visits. The tests answer every tile
  themselves: none of them asks OpenStreetMap for anything.
- A layer behind the map is drawn once, as one path of lines and one of points counted from its own corner, and then
  only moved: a matrix on its group follows the view (`drawingMatrix` in `layers.ts`), with `vector-effect:
  non-scaling-stroke` to keep the lines thin. A picture gets the six numbers of its world file as a matrix. A file of
  more than 600,000 corners is refused with what to do about it. The page's policy lets pictures in from `blob:` for
  this, and from nowhere else new.
- The marks of the map shrink before they touch (`typicalLength` in `map.ts`): a town of a thousand manholes is
  readable from far away, and the marks are their full size again close up.
- The table of all parts has the fields of the form (`src/swmm/edit/sheet.ts`), so a row refuses what the form refuses.
  A change that leaves a number as it is does not check it: a natural channel has roughness 0 in its row.
  A value for many rows is written in one pass through the section, and the rows of a section are found by name through
  an index made once for each state of the model: reading the fields of 4,000 pipes takes a third of a second.
- Two runs are compared part by part (`src/swmm/results/compare.ts`), and `src/swmm/app/versus.ts` puts it in words. A
  difference under 1% is left out, because SWMM's own tolerances move a number that far.
- The engine is EPA's C code compiled to WebAssembly and run in a worker (`engine/`, `src/swmm/engine/`). EPA's Windows
  build computes 548 of SWMM's divisions as multiplications; `engine/epa-arithmetic.json` lists them, read from the
  listing of Microsoft's compiler, and the build writes them into its copy of the source so that the engine rounds alike.
- On 34 test models it stops at the same errors and gives the same warnings as EPA's Windows program. On 22 of the 32
  with results every saved number is the same to the last bit, and on four more a few differ in the last digit. The
  other six do not settle: EPA's own program changes their reports when one pipe is made a millionth of a millionth
  longer. `engine/README.md` has the numbers.
- This page is its own site, with its own Worker, so that only its scripts may compile WebAssembly.

## Where does that EPANET model run out of pressure?

[epanet-web.funengtools.com](https://epanet-web.funengtools.com/)

Drop in an EPANET `.inp` file, and EPA's EPANET 2.2 runs it in the browser: the lowest pressure with its node and time, how
many junctions fall below a pressure that the visitor sets, whether any goes below zero, and the fastest water. The map
colours the nodes by pressure, head or demand and the links by velocity, flow or head loss, over the whole run or at one
time of it. The chart, a table of every part and EPANET's own report are in the drawer under the map, and the report and
the results file can be saved. The page reads a model and does not change it. The model never leaves the visitor's computer.

- The desk from 1100 px of width, the drawer and its kept heights (`epanet-web.dock`) work as those of the SWMM page.
- The classes of the map come from the worst value of each part over the run and stay the same at every time, so a colour
  means one thing. A ring marks a junction below the pressure that is enough (`epanet-web.pressure`): 28 m, 275 kPa or
  40 psi until the visitor types another. That number is a common lower limit and not a rule of EPANET.
- Lowest and highest are over the report times, which is what the results file has.
- EPANET lists the nodes of its results in another order than the file, and a node and a link may share a name. Parts are
  matched by kind and name.
- The example, Alder Bend, is invented: one long thin pipe feeds a ridge, and its pressure fails in the morning peak.

## Canadian weather data, ready to use

[funengtools.com/canadian-weather-data](https://funengtools.com/canadian-weather-data/)

Hourly or daily data of any ECCC station and period, for Excel, SWMM and HEC-HMS, with the gaps listed. The browser reads
it straight from ECCC's service at `api.weather.gc.ca`, and this is the only page that may talk to another site.

- ECCC stamps an hour at its end. SWMM wants the start and HEC the end, so each file has its own times. The proof is in
  the daily totals: the hours from 06:00 to 06:00 UTC add up to them only that way.
- Checked in HEC-HMS 4.14 and SWMM 5.2.4: both total the rain of the files exactly. HEC-HMS uses every value at its own
  time and reports the same number of gaps.
- `scripts/build-weather-stations.mjs` lists the stations and looks for a year in which each one had hourly rain. Many
  airports report every hour and never an hourly rain amount.

## How rare was that storm?

[funengtools.com/how-rare-was-that-storm](https://funengtools.com/how-rare-was-that-storm/)

Type how much it rained, for how long and where. The page answers with a return period: 60 mm in 2 hours at Toronto
City is about a 1-in-44-year storm. It then gives the odds for one year and for a 25-year mortgage, the station's own
record, the 95% range, the same storm at 751 stations across Canada, and the working with the station's numbers in it.

- The curves are those of Environment and Climate Change Canada (ECCC): a Gumbel distribution fitted by the method of
  moments to the heaviest rain of each year, IDF release 3.40.
- ECCC publishes nine durations. The others are read between the two neighbours on logarithmic scales, as on a printed
  IDF chart, and the page says so.
- ECCC's tables run from 2 to 200 years, so the page says "an ordinary storm" below that and "rarer than 1 in 200
  years" above it instead of inventing a number.

## How much water runs off?

[funengtools.com/how-much-water-runs-off](https://funengtools.com/how-much-water-runs-off/)

The peak flow off a site by the rational method, `Q = CiA / 0.36`, with the rain of any ECCC station built in. A site can
have up to six surfaces. Two hectares of single-family homes at Toronto City send off about 254 L/s in a 10-year storm.

- The runoff coefficients, the typical times of concentration, the Airport and Bransby Williams formulas and the extra
  for rare storms are those of Ontario's MTO Hydrotechnical Design Charts (January 2023).
- Above 80 ha the page says the method no longer fits.

## How big a pipe does it need?

[funengtools.com/how-big-a-pipe](https://funengtools.com/how-big-a-pipe/)

The smallest standard round pipe that carries a flow on a slope, by Manning's formula, with how deep and how fast the
water runs in it. The drawing is to scale, down to the rubber duck. 254 L/s on a 1% slope needs a 450 mm pipe.

- The roughness, the smallest sizes and the limits on speed are those of Ontario's sewer design criteria (May 2023).
  The sizes are the ones made in Canada.

## Will the street flood?

[funengtools.com/will-the-street-flood](https://funengtools.com/will-the-street-flood/)

How deep a storm runs along the curbs once the pipe under the street is full. Three hectares of homes at Toronto City on a
1% slope with a 450 mm pipe: the 100-year storm runs 9 cm deep, from curb to curb. "Let it rain" plays the storm.

- The runoff is that of the tool above, over 10 minutes. The pipe takes what it carries full, by Manning's formula, and
  the rest runs along both curbs by the gutter formula of HEC-22, summed over the road and the grass beside it.
- The page compares the depth with Toronto's rule for new local streets, and the depth and speed with what a child of
  20 kg can withstand (Toronto's Design Criteria for Sewers and Watermains, July 2026).

## How big a pond does it need?

[funengtools.com/how-big-a-pond](https://funengtools.com/how-big-a-pond/)

The room that holds a storm back, in a pond, a tank or on a parking lot, so that the site lets out no more than it may. Five
hectares of townhouses at Toronto City that may let out what a field did in a 2-year storm need about 1,690 m³ for the
100-year storm: an NHL rink, filled to the top of its boards. "Let it rain" fills the pond and empties it again.

- What comes in is the runoff of the tool above, for every length of rain from 10 minutes to a day. The one that needs the
  most room counts.
- The hole at the bottom lets out less while the water is low, so the pond is a little bigger than the modified rational
  method says. On a parking lot, where the hole is far below the water, that method is used as it is.
- The release rules, the runoff of a field, the smallest hole, the slopes and the depths are those of Toronto (July 2026),
  Mississauga (2025) and Ontario's Stormwater Management Planning and Design Manual (March 2003).

## How big a rain garden does your roof need?

[funengtools.com/how-big-a-rain-garden](https://funengtools.com/how-big-a-rain-garden/)

The garden that soaks up what runs off a roof once the rain barrels are full. For a roof of 120 m² at Toronto City, one
barrel and a dip of 15 cm in loam, a 2-year storm needs about 21 m². "Let it rain" fills the barrel, then the garden, and
lets it drain. A test with a shovel, a bucket and a ruler gives the speed of your own soil.

- Every length of rain from 10 minutes to a day is tried, and the one that needs the most garden counts. The formula is
  the one in the Low Impact Development guide of the Toronto region, with the rain on the garden itself counted too.
- The soils are those of Ontario's Stormwater Management Planning and Design Manual (March 2003). The soil test, the
  depths and the distances are those of the Toronto region's guide and of the Capital Regional District in Victoria.

## Can you spot a 100-year storm?

[funengtools.com/can-you-spot-a-100-year-storm](https://funengtools.com/can-you-spot-a-100-year-storm/)

A daily quiz with five real storms. It says how much it rained, for how long and where, and what a typical year brings
there; the player guesses how rare that was. Everyone gets the same five on the same day, and `?round=1` opens a round
again. The answers stay in the player's browser.

- The storms are yearly records of ECCC's stations with at least 20 years of data. How rare each one was comes from the
  same curves as in the first tool, and every storm links to it.
- No storm is close to the line between two answers, and every round has at least one 100-year storm.

## How the numbers are checked

- `scripts/build-data.mjs` repeats ECCC's fit at every station and duration. It stops, writing nothing, unless all of
  its 45,535 depths and 45,535 confidence limits match ECCC's tables to 0.01 mm, and the tables match each station's own
  file. ECCC's tables list Ste-Clotilde (7027039) twice, with records to 2021 and to 2024. The site uses the first, as
  the station's own file does.
- `src/shared/rarity.test.ts` compares what the site ships with those tables again on every run.
- `src/shared/runoff.test.ts`, `src/shared/manning.test.ts` and `src/flood/street.test.ts` work through the examples
  printed in the U.S. Federal Highway Administration's Urban Drainage Design Manual (HEC-22, 2024), Ontario's charts and
  an Ontario drainage report.
- `src/pond/storage.test.ts` follows the water into and out of ponds, tanks and parking lots in small steps of time, and
  compares the quick rule with two Ottawa site reports and the time to empty with the formula in Ontario's manual.
  `src/pond/need.test.ts` tries every minute of rain without the shortcut that the page takes.
- `src/garden/size.test.ts` sends the rain through the barrels and into the garden in small steps of time. The garden the
  page gives is full to the brim when the rain stops, and no other length of rain fills it further.
- `src/quiz/rounds.test.ts` looks up all 1,830 storms of the quiz in the yearly records, and works out again what the page
  says about them.
- `src/pages.test.ts` keeps the numbers written in the pages in step with the data.

## Run it

```sh
npm install
npm run dev                                      # http://localhost:5173
npm test                                         # unit tests

npx playwright install chromium webkit firefox   # once
npm run test:e2e                                 # the production build in Chrome, Safari, iPhone and Firefox engines

npm run dev:swmm                                 # the SWMM page, http://localhost:5173
npm run test:e2e:swmm                            # its browser tests

npm run dev:epanet                               # the EPANET page, http://localhost:5173
npm run test:e2e:epanet                          # its browser tests
```

The browser tests run the production build in `wrangler dev`, so the security headers, redirects and 404 page are the
real ones.

## Where things are

| Path | What it holds |
|---|---|
| `index.html`, `404.html` | The home page and the page for wrong addresses |
| `how-rare-was-that-storm/`, `how-much-water-runs-off/`, `how-big-a-pipe/`, `will-the-street-flood/`, `how-big-a-pond/`, `how-big-a-rain-garden/`, `can-you-spot-a-100-year-storm/` | The page of each tool |
| `src/storm/`, `src/flow/`, `src/pipe/`, `src/flood/`, `src/pond/`, `src/garden/` | The code of each tool: every sentence (`words.ts`), the address (`state.ts`), the drawing, the working (`how.ts`) and arithmetic of its own (`street.ts`, `storage.ts`, `need.ts`, `outlet.ts`, `size.ts`) |
| `what-changed-in-that-swmm-model/`, `src/compare/` | The SWMM comparison: reading a model (`model.ts`), what its sections mean (`parts.ts`), the differences (`diff.ts`) and the checks (`checks.ts`) |
| `swmm-web/`, `src/swmm/app/` | The page at swmm-web.funengtools.com: its own build (`vite.swmm.config.ts`), Worker and headers, the desk and its drawer of tabs (`main.ts`), the map and its tools (`map.ts`, `main.ts`), the form (`panel.ts`), the chart (`chart.ts`), the profile (`route.ts`, `profile.ts`), the water of one time (`wet.ts`), the colours of a number (`theme.ts`), the street map (`place.ts`), the drawings behind the map and the map as a file (`layers.ts`, `mapfile.ts`), several parts at once (`group.ts`), their lines in one chart (`together.ts`), measured values and how a run fits them (`measured.ts`), the Data tab with the tables of a model (`data.ts`), the form of the control rules (`rules.ts`), the table of all parts (`sheet.ts`), the words of a comparison (`versus.ts`) and the example model |
| `src/swmm/edit/` | Changing a model: the file as lines (`doc.ts`), adding, moving, renaming and removing parts (`objects.ts`), the fields of each kind of part (`fields.ts`), the units of a model (`units.ts`), rain tables and curves (`tables.ts`), every table and where it is used (`named.ts`), the cross-sections of channels (`transects.ts`), LID controls and where they are put (`lids.ts`), pollutants and land uses (`quality.ts`), aquifers and groundwater (`groundwater.ts`), snow packs and the air (`snow.ts`), unit hydrographs and the rain that leaks into a sewer (`rdii.ts`), the evaporation (`evaporation.ts`), splitting and joining pipes (`pipes.ts`), a slope for a pipe (`slopes.ts`), bends and corners (`handles.ts`), sizes from a run (`sizing.ts`), the cheapest way to stop the flooding (`cheapest.ts`), the audit (`audit.ts`), control rules and their formulas (`rules.ts`, `formula.ts`), one value for many parts (`sheet.ts`), and an empty model (`blank.ts`) |
| `engine/`, `src/swmm/engine/` | EPA SWMM 5.2.4 as WebAssembly: how it is built (`engine/build.mjs`, `shim.c`), the compiled engine, and the worker that runs a model (`run.ts`) |
| `src/swmm/results/` | Reading SWMM's results file (`read.ts`) and report (`report.ts`), peaks and volumes (`summary.ts`), and two runs side by side (`compare.ts`) |
| `epanet-web/`, `src/epanet/app/` | The page at epanet-web.funengtools.com: its own build (`vite.epanet.config.ts`), Worker and headers, the desk (`main.ts`), its drawer (`drawer.ts`), the verdict (`verdict.ts`), the lowest and highest of every part (`extremes.ts`), the map (`network.ts`, `map.ts`) and its classes (`theme.ts`), the chart (`chart.ts`), the table (`table.ts`), what the file says of a part (`facts.ts`) and the example model |
| `canadian-weather-data/`, `src/weather/` | The weather data: asking ECCC (`eccc.ts`), gaps and totals (`record.ts`) and the files (`files.ts`) |
| `src/quiz/` | The quiz: the round of a day (`rounds.ts`), the points, what the browser remembers (`memory.ts`) and every sentence |
| `src/shared/` | What tools share: ECCC's rainfall (`idf.ts`, `gumbel.ts`), how rare a storm is (`rarity.ts`, `gauge.ts`), runoff (`runoff.ts`, `surfaces.ts`), pipes (`manning.ts`), the station search, the blanks in the sentence, numbers and units |
| `src/styles/` | One file for each page, which imports what it shares: `base.css` for every page, `tool.css` for the calculators, `work.css` for the two tools for work |
| `src/data/` | Stations, towns and map outlines, built by `scripts/build-data.mjs`, and the storms of the quiz, picked by `scripts/build-quiz.mjs` |
| `public/data/years/` | The yearly record of each station, loaded when the station is opened |
| `redirects/` | A small Worker that sends `www.funengtools.com` and plain `http` to the main address |

There is no framework and no tracking. A visitor's browser talks to this site only, and on the weather page also to ECCC.

## Rebuild the data

The sources are not in this repository. The comment at the top of `scripts/build-data.mjs` says what each one is.

```sh
node scripts/build-data.mjs --stations <folder> --tables <folder> --provinces <file> --towns <file>
```

`node scripts/build-quiz.mjs` picks the storms of the quiz from that data. It always picks the same ones from the same data;
after a new IDF release the rounds are new too.

`scripts/make-images.mjs` renders the icons and link previews again after a change to the look.

## Publish

```sh
npm run deploy             # funengtools.com
npm run test:live          # the browser tests again, on the published site
npm run deploy:redirects   # www and plain http, only when they change

npm run deploy:swmm        # swmm-web.funengtools.com
npm run test:live:swmm     # its browser tests, on the published page

npm run deploy:epanet      # epanet-web.funengtools.com
npm run test:live:epanet   # its browser tests, on the published page
```

## Add a tool

1. Make a folder with an `index.html`, starting from another tool's, and add it to `input` in `vite.config.ts`.
2. Hang it on the board in `index.html`.
3. Add its address to `public/sitemap.xml`, `src/pages.test.ts` and `TOOLS` in `e2e/site.spec.ts`.
4. Add its preview picture to `scripts/make-images.mjs`, and run that.

[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) names what comes from others and its licences. Each site hands out the
licence texts that have to go with it at `/licences.txt`, from `public/`, `swmm-web/public/` and `epanet-web/public/`.
