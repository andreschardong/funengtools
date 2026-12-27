// What the page calls, and how the engine finds its files. The engine is EPA's code but for 548 divisions (README.md).
#include <ctype.h>
#include <dirent.h>
#include <errno.h>
#include <math.h>
#include <string.h>
#include <strings.h>
#include <emscripten.h>
#include "headers.h"
#include "swmm5.h"

#define CTRL_Z 0x1A

static int opened;

// ---------------------------------------------------------------- the run: swmm_run() in pieces, to report progress between them

EMSCRIPTEN_KEEPALIVE int engine_open(const char *inp, const char *rpt, const char *out)
{
    swmm_open(inp, rpt, out);
    opened = !ErrorCode;
    if (opened) swmm_start(TRUE);
    return ErrorCode;
}

// How large the .out file will be, give or take two report periods, so that the page can make room for it in one piece.
EMSCRIPTEN_KEEPALIVE double engine_output_size(void)
{
    int pollutants = IgnoreQuality ? 0 : Nobjects[POLLUT];
    double numbers = MAX_SYS_RESULTS;
    for (int j = 0; j < Nobjects[SUBCATCH]; j++) if (Subcatch[j].rptFlag) numbers += MAX_SUBCATCH_RESULTS - 1 + pollutants;
    for (int j = 0; j < Nobjects[NODE]; j++) if (Node[j].rptFlag) numbers += MAX_NODE_RESULTS - 1 + pollutants;
    for (int j = 0; j < Nobjects[LINK]; j++) if (Link[j].rptFlag) numbers += MAX_LINK_RESULTS - 1 + pollutants;
    double periods = ceil((EndDateTime - ReportStart) * SECperDAY / ReportStep) + 1;
    // Emscripten throws the room away again when a file has nothing in it yet.
    fflush(Fout.file);
    return ftell(Fout.file) + periods * (sizeof(double) + numbers * sizeof(float)) + 6 * sizeof(int);
}

// Runs for about this many milliseconds. Returns the share that is done; 1 is the end, good or bad.
EMSCRIPTEN_KEEPALIVE double engine_advance(double milliseconds)
{
    double elapsed;
    double until = emscripten_get_now() + milliseconds;
    int steps = 0;
    do
    {
        swmm_step(&elapsed);
        if (ErrorCode || elapsed <= 0.0) return 1.0;
    } while (++steps % 16 || emscripten_get_now() < until);
    return MIN(elapsed * MSECperDAY / TotalDuration, 0.9999);
}

EMSCRIPTEN_KEEPALIVE int engine_close(void)
{
    if (opened) swmm_end();
    swmm_close();
    return ErrorCode;
}

// After a crash: what SWMM had already written goes into the report file.
EMSCRIPTEN_KEEPALIVE void engine_flush(void)
{
    fflush(NULL);
}

// ---------------------------------------------------------------- files

FILE *__real_fopen(const char *path, const char *mode);

// Models name files by paths of somebody's Windows computer. All files are in one folder here, so only the name counts, in
// any capitals.
static const char *find_file(const char *path)
{
    static char found[MAXFNAME + 1];
    const char *name = path;
    for (const char *c = path; *c; c++) if (*c == '/' || *c == '\\' || *c == ':') name = c + 1;

    DIR *folder = opendir(".");
    struct dirent *entry;
    found[0] = '\0';
    while (folder && (entry = readdir(folder)))
    {
        if (strcasecmp(entry->d_name, name) || strlen(entry->d_name) > MAXFNAME) continue;
        if (!found[0] || !strcmp(entry->d_name, name)) strcpy(found, entry->d_name);
    }
    if (folder) closedir(folder);
    return found[0] ? found : name;
}

// Text files read the way Windows does, where a line ends in one character and Ctrl-Z ends the file. SWMM tells some rain
// files apart by the length of a line.
static void to_plain_lines(const char *name)
{
    static const char plain[] = ".plain";
    FILE *from = __real_fopen(name, "rb");
    if (!from) return;
    int c, changed = 0;
    FILE *to = __real_fopen(plain, "wb");
    while (to && (c = getc(from)) != EOF)
    {
        if (c == CTRL_Z) { changed = 1; break; }
        if (c == '\r')
        {
            int next = getc(from);
            if (next == '\n') { c = next; changed = 1; }
            else if (next != EOF) ungetc(next, from);
        }
        putc(c, to);
    }
    fclose(from);
    if (to) fclose(to);
    if (to && changed) rename(plain, name);
    else remove(plain);
}

FILE *__wrap_fopen(const char *path, const char *mode)
{
    const char *name = find_file(path);
    if (!*name) { errno = ENOENT; return NULL; }
    if (!strcmp(mode, "rt")) to_plain_lines(name);
    return __real_fopen(name, mode);
}

// SWMM puts the folder of the model in front of the names it reads. Without one, its messages show the name as in the model.
char *__wrap_realpath(const char *path, char *resolved)
{
    errno = ENOENT;
    return NULL;
}
