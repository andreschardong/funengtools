# Step 2 of 4. Compiles the marked copy with Microsoft's compiler and EPA's settings (fast floating point, whole program)
# and keeps the assembly listings. EPA's own program was built with Visual Studio 2019; this was run with the 2022 tools.
# Usage: python -I listing.py <marked folder> <out folder> <clone of SWMM> [vcvars64.bat]
import sys, os, subprocess, shutil
marked, out, clone = (os.path.abspath(p) for p in sys.argv[1:4])
vcvars = sys.argv[4] if len(sys.argv) > 4 else r'C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat'
settings = subprocess.run(f'cmd /c ""{vcvars}" >nul && set"', capture_output=True, text=True, shell=True).stdout
env = dict(line.split('=', 1) for line in settings.splitlines() if '=' in line)
cl = shutil.which('cl', path=next(v for k, v in env.items() if k.upper() == 'PATH'))
if os.path.exists(out): shutil.rmtree(out)
os.makedirs(out)
files = [os.path.join(marked, n) for n in sorted(os.listdir(marked)) if n.endswith('.c')] + [os.path.join(clone, 'src', 'run', 'main.c')]
done = subprocess.run([cl, '/nologo', '/w', '/MD', '/O2', '/Ob2', '/DNDEBUG', '/fp:fast', '/GL', '/FAs', '/Fa' + out + os.sep, '/FI' + os.path.join(marked, 'tagv.h'),
                       '/I' + marked, '/I' + os.path.join(marked, 'include'), '/I' + os.path.join(clone, 'src', 'solver', 'include'),
                       '/Fo' + out + os.sep, '/Fe' + os.path.join(out, 'marked.exe'), *files, '/link', '/LTCG'], env=env, capture_output=True, text=True)
errors = [line for line in done.stdout.splitlines() if ' error ' in line]
print('exit', done.returncode, '|', len(errors), 'errors |', len([f for f in os.listdir(out) if f.endswith('.asm')]), 'listings')
for line in errors[:40]: print('  ', line[-150:])
