import { messageOf } from './messageOf';

type Callback = () => unknown;

export default class ScriptComposer {
    protected readonly separator = '-----------------' as const;

    protected callbacks: Callback[] = [];
    protected name: string;

    constructor({ callbacks, name }: { callbacks: Callback[]; name?: string }) {
        this.callbacks = callbacks;
        this.name = name || 'Unnamed Script Composer';
    }

    /** Runs the callbacks in order. The first that fails stops the run, and fails the process. */
    public async run() {
        console.log(this.separator);
        console.log(`Running ${this.name}...`);
        for (const callback of this.callbacks) {
            console.log(`${this.name}: Executing ${callback.name}...`);
            try {
                await callback();
            } catch (error) {
                console.error(`${this.name}: Error executing ${callback.name}`);
                console.error(messageOf(error));
                process.exitCode = 1;
                return;
            }
            console.log(this.separator);
        }
    }
}
