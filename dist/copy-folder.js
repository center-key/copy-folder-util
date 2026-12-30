//! copy-folder-util v1.2.7 ~~ https://github.com/center-key/copy-folder-util ~~ MIT License

import { cliArgvUtil } from 'cli-argv-util';
import chalk from 'chalk';
import fs from 'node:fs';
import log from 'fancy-log';
import path from 'node:path';
import slash from 'slash';
const matchesFile = (name, settings) => !copyFolder.extraneous.files.includes(name) &&
    (!settings.basename || name.replace(/[.].*/, '') === settings.basename) &&
    (!Array.isArray(settings.fileExtensions) || !settings.fileExtensions.length ||
        settings.fileExtensions.includes(path.extname(name)));
const isInside = (folder, candidate) => {
    const relative = path.relative(folder, candidate);
    return !!relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
};
const copyFolder = {
    version: '1.2.7',
    extraneous: {
        files: ['.DS_Store', 'Thumbs.db', 'desktop.ini'],
        folders: ['.git', 'node_modules'],
    },
    assertOk(ok, message) {
        if (!ok)
            throw new Error(`[copy-folder-util] ${message}`);
    },
    cp(sourceFolder, targetFolder, options) {
        const defaults = {
            basename: null,
            cd: null,
            fileExtensions: [],
        };
        const settings = { ...defaults, ...options };
        const startTime = Date.now();
        const cleanPath = (folder) => !folder ? '' : slash(path.normalize(folder)).replace(/\/$/, '');
        const startFolder = settings.cd ? cleanPath(settings.cd) + '/' : '';
        const source = cleanPath(startFolder + sourceFolder);
        const target = cleanPath(startFolder + targetFolder);
        if (targetFolder)
            fs.mkdirSync(target, { recursive: true });
        const error = !sourceFolder ? 'Must specify the source folder path.' :
            !targetFolder ? 'Must specify the target folder path.' :
                !fs.existsSync(source) ? 'Source folder does not exist: ' + source :
                    !fs.existsSync(target) ? 'Target folder cannot be created: ' + target :
                        !fs.statSync(source).isDirectory() ? 'Source is not a folder: ' + source :
                            !fs.statSync(target).isDirectory() ? 'Target is not a folder: ' + target :
                                null;
        copyFolder.assertOk(!error, error);
        const files = [];
        const posixPath = (nativePath) => slash(nativePath.replace(/.*:/, ''));
        const filter = (origin, dest) => {
            const isFile = fs.statSync(origin).isFile();
            const name = path.basename(origin);
            const ancestor = cliArgvUtil.calcAncestor(posixPath(origin), posixPath(dest));
            const keepFolder = !isFile && !copyFolder.extraneous.folders.includes(name);
            const keepFile = isFile && matchesFile(name, settings);
            if (keepFile)
                files.push({
                    filename: name,
                    origin: path.dirname(ancestor.source) + '/',
                    dest: path.dirname(ancestor.target) + '/',
                });
            return keepFolder || keepFile;
        };
        const output = path.resolve(target);
        const copy = (origin, dest) => {
            if (!isInside(origin, output)) {
                fs.cpSync(origin, dest, { filter: filter, recursive: true });
                return;
            }
            if (!filter(origin, dest))
                return;
            fs.mkdirSync(dest, { recursive: true });
            for (const name of fs.readdirSync(origin)) {
                const child = path.join(origin, name);
                if (path.relative(child, output))
                    copy(child, path.join(dest, name));
            }
        };
        copy(source, target);
        return {
            source: source,
            target: target,
            count: files.length,
            duration: Date.now() - startTime,
            files: files,
        };
    },
    watch(sourceFolder, targetFolder, options = {}) {
        const { debounceMs = 100, onCopy, ...settings } = options;
        const initial = copyFolder.cp(sourceFolder, targetFolder, settings);
        const source = fs.realpathSync.native(initial.source);
        const target = fs.realpathSync.native(initial.target);
        let timer;
        const recopy = () => {
            let results;
            try {
                results = copyFolder.cp(sourceFolder, targetFolder, settings);
            }
            catch (error) {
                console.error(error);
                return;
            }
            onCopy?.(results);
        };
        const ignored = (filename) => {
            const origin = path.resolve(source, filename);
            const parts = path.relative(source, origin).split(path.sep);
            if (origin === target || isInside(target, origin) ||
                parts.some(name => copyFolder.extraneous.folders.includes(name)))
                return true;
            const stats = fs.statSync(origin, { throwIfNoEntry: false });
            return !stats?.isDirectory() && !matchesFile(path.basename(origin), settings);
        };
        const watcher = fs.watch(source, { recursive: true }, (event, filename) => {
            try {
                if (filename && ignored(filename))
                    return;
            }
            catch (error) {
                console.error(error);
                return;
            }
            clearTimeout(timer);
            timer = setTimeout(recopy, debounceMs);
        });
        watcher.on('error', (error) => console.error(error));
        const close = () => {
            clearTimeout(timer);
            watcher.close();
        };
        try {
            onCopy?.(initial);
        }
        catch (error) {
            close();
            throw error;
        }
        return { initial: initial, close: close };
    },
    reporter(results, options) {
        const defaults = {
            summaryOnly: false,
        };
        const settings = { ...defaults, ...options };
        const name = chalk.gray('copy-folder');
        const version = chalk.gray('v' + copyFolder.version);
        const message = `(files: ${results.count}, ${results.duration}ms)`;
        const summary = results.count ? chalk.blue(message) : chalk.redBright(message);
        log(name, version, results.source, summary);
        const logFile = (file, index) => log(name, chalk.magenta(index + 1), chalk.green(file.dest) + chalk.white(file.filename));
        if (!settings.summaryOnly)
            results.files.forEach(logFile);
        return results;
    },
    cli() {
        const validFlags = ['basename', 'cd', 'ext', 'note', 'quiet', 'summary', 'watch'];
        const cli = cliArgvUtil.parse(validFlags);
        const source = cli.params[0];
        const target = cli.params[1];
        const error = cli.invalidFlag ? cli.invalidFlagMsg :
            !source ? 'Missing source folder.' :
                !target ? 'Missing target folder.' :
                    cli.paramCount > 2 ? 'Extraneous parameter: ' + cli.params[2] :
                        null;
        copyFolder.assertOk(!error, error);
        const options = {
            basename: cli.flagMap.basename ?? null,
            cd: cli.flagMap.cd ?? null,
            fileExtensions: cli.flagMap.ext?.split(',') ?? [],
        };
        const report = (results) => {
            if (!cli.flagOn.quiet)
                copyFolder.reporter(results, { summaryOnly: cli.flagOn.summary });
        };
        if (cli.flagOn.watch) {
            const handle = copyFolder.watch(source, target, { ...options, onCopy: report });
            const stop = () => {
                handle.close();
                process.off('SIGINT', stop);
                process.off('SIGTERM', stop);
            };
            process.once('SIGINT', stop);
            process.once('SIGTERM', stop);
        }
        else
            report(copyFolder.cp(source, target, options));
    },
};
export { copyFolder };
