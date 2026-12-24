// What the page calls, and how the engine finds its files. The engine itself is EPA's code, unchanged.
#include <dirent.h>
#include <errno.h>
#include <math.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <emscripten.h>
#include "types.h"
#include "epanet2.h"

#define CTRL_Z 0x1A

extern Project *_defaultProject;

// ---------------------------------------------------------------- the run

// How often the page hears about progress, in milliseconds.
#define EVERY 50

// `size` is how large the .out file will be, so that the page can make room for it in one piece. `writing` tells that the
// engine has started it.
EM_JS(void, tell_page, (double share, double size, int writing), { Module.onStep(share, size, !!writing); });

// The .out file is as long as this, or shorter where the run stops before its end.
static double output_size(const Project *p)
{
    const Network *net = &p->network;
    const Times *time = &p->times;
    double head = 15 * sizeof(INT4) + 3 * (TITLELEN + 1) + 2 * (MAXFNAME + 1) + 2 * (MAXID + 1)
        + net->Nnodes * (MAXID + 1.0 + sizeof(REAL4)) + net->Nlinks * (MAXID + 1.0 + 3 * sizeof(INT4) + 2 * sizeof(REAL4))
        + net->Ntanks * (sizeof(INT4) + sizeof(REAL4)) + net->Npumps * (sizeof(INT4) + 6.0 * sizeof(REAL4)) + sizeof(REAL4);
    double period = (net->Nnodes * (double)(QUALITY - DEMAND + 1) + net->Nlinks * (double)(FRICTION - FLOW + 1)) * sizeof(REAL4);
    double periods = p->report.Tstatflag == SERIES && time->Rstep > 0 ? (time->Dur - time->Rstart) / time->Rstep + 1 : 1;
    return head + periods * period + 4 * sizeof(REAL4) + 3 * sizeof(INT4);
}

// EPANET calls this before every step: through the whole time for the hydraulics, and then again for the water quality.
static void on_step(char *message)
{
    static double next;
    static int writing;
    const Project *p = _defaultProject;
    double now = emscripten_get_now();
    int starts_writing = !writing && p->quality.OpenQflag;
    if (now < next && !starts_writing) return;
    next = now + EVERY;
    if (starts_writing)
    {
        writing = 1;
        // Emscripten throws the room for a file away again when the file has nothing in it yet.
        fflush(p->outfile.OutFile);
    }

    double share = p->times.Dur > 0 ? (double)p->times.Htime / p->times.Dur : 0;
    if (p->quality.Qualflag != NONE && p->outfile.Hydflag != USE) share = (share + writing) / 2;
    else if (p->quality.Qualflag == NONE && writing) share = 1;
    tell_page(MIN(share, 0.9999), output_size(p), writing);
}

// Returns EPANET's code: 0, a warning up to 6, or an error above 100.
EMSCRIPTEN_KEEPALIVE int engine_run(const char *inp, const char *rpt, const char *out)
{
    return ENepanet(inp, rpt, out, on_step);
}

// After a crash: what EPANET had already written goes into the report file.
EMSCRIPTEN_KEEPALIVE void engine_flush(void)
{
    fflush(NULL);
}

// The guard of the stack found that EPANET wrote past the end of an array.
EM_JS(void, stop_the_run, (void), { throw new Error("a value in the model is longer than EPANET has room for."); });
void __wrap___stack_chk_fail(void)
{
    stop_the_run();
}

// ---------------------------------------------------------------- the numbers of the report

int __real_snprintf(char *text, size_t size, const char *format, ...);

// EPA's 32-bit program prints a number exactly halfway between two decimals as the one further from zero: 974.125 as 974.13.
// Emscripten's library takes the even digit, 974.12. The number next to the half, away from zero, prints as EPA's program
// prints the half. This gives that one for a half, and every other number back as it is.
static double past_half(double x, int decimals, int scientific)
{
    union { double number; uint64_t bits; } u = { x };
    int power = (int)(u.bits >> 52 & 0x7FF);
    uint64_t odd = u.bits & 0xFFFFFFFFFFFFF;
    if (power == 0x7FF || (!power && !odd)) return x;
    if (power) odd |= 1ULL << 52;
    else power = 1;
    // The number is odd * 2^power from here on.
    int zeros = __builtin_ctzll(odd);
    odd >>= zeros;
    power += zeros - 1075;

    if (scientific)
    {
        char text[40];
        __real_snprintf(text, sizeof text, "%.17e", x);
        decimals -= atoi(strchr(text, 'e') + 1);
    }
    // A half is an odd number, times 10^-decimals, divided by 2.
    if (power != -decimals - 1) return x;
    u.bits++;
    double step = fabs(u.number - x);
    for (; decimals < 0; decimals++, odd /= 5, step /= 10) if (odd % 5) return x;
    // In a number of 16 digits or more, the next one can be further than the last digit that prints. It stays as it is.
    for (; decimals > 0; decimals--) step *= 10;
    return step < 1 ? u.number : x;
}

// Goes through the numbers that a format prints, and changes the halves where they stand: Emscripten's compiler hands them
// over in one piece of memory, made for this call alone.
static void move_halves(const char *format, va_list numbers)
{
    for (const char *c = format; (c = strchr(c, '%')); c++)
    {
        int decimals = 6, longs = 0;
        c += 1 + strspn(c + 1, "-+ 0#");
        if (*c == '*') { va_arg(numbers, int); c++; }
        else c += strspn(c, "0123456789");
        if (*c == '.')
        {
            c++;
            if (*c == '*') { decimals = va_arg(numbers, int); c++; }
            else { decimals = atoi(c); c += strspn(c, "0123456789"); }
            if (decimals < 0) decimals = 6;
        }
        for (; *c == 'l' || *c == 'h'; c++) longs += *c == 'l';
        if (!*c) return;
        if (*c == '%') continue;
        if (*c == 'f' || *c == 'e')
        {
            double *number = (double *)(((uintptr_t)numbers + 7) & ~(uintptr_t)7);
            *number = past_half(va_arg(numbers, double), decimals, *c == 'e');
        }
        else if (longs > 1) va_arg(numbers, long long);
        else va_arg(numbers, int);
    }
}

#define PRINT(call) \
    va_list numbers; \
    va_start(numbers, format); \
    move_halves(format, numbers); \
    int length = call; \
    va_end(numbers); \
    return length

int __wrap_fprintf(FILE *file, const char *format, ...) { PRINT(vfprintf(file, format, numbers)); }
int __wrap_sprintf(char *text, const char *format, ...) { PRINT(vsprintf(text, format, numbers)); }
int __wrap_snprintf(char *text, size_t size, const char *format, ...) { PRINT(vsnprintf(text, size, format, numbers)); }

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

// Text files read the way Windows does, where a line ends in one character and Ctrl-Z ends the file. EPANET cuts a line after
// 1,023 characters and would count the other one.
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
