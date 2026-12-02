

(() => {

    'use strict';

    const todayChile = () => {

        const parts = new Intl.DateTimeFormat('en-US', {

            timeZone: 'America/Santiago',

            year: 'numeric', month: '2-digit', day: '2-digit'

        }).formatToParts(new Date());

        const get = type => parts.find(p => p.type === type).value;

        return `${get('year')}-${get('month')}-${get('day')}`;

    };

    const dayLabel = day => new Date(day + 'T12:00:00Z')

        .toLocaleDateString('es-CL', {

            timeZone: 'America/Santiago',

            day: 'numeric', month: 'long', year: 'numeric'

        });

    const names = {

        excavation: 'Excavación y perfilado',

        topography: 'Chequeo topográfico',

        partial_seal: 'Sellado parcial',

        sealing: 'Sellado',

        mesh_frames: 'Malla y marcos',

        unobserved: 'Sin actividad identificada'

    };

    const el = id => document.getElementById(id);

    const label = code => names[code] || code || 'Sin actividad informada';

    const date = value => new Date(value).toLocaleString('es-CL', {

        timeZone: 'America/Santiago', hour12: false

    });

    const duration = ms => {

        const s = Math.max(0, Math.floor(ms / 1000));

        return `${Math.floor(s / 3600)} h ${Math.floor(s % 3600 / 60)} min ${s % 60} s`;

    };



    function addRow(body, values) {

        const tr = document.createElement('tr');

        for (const value of values) {

            const td = document.createElement('td');

            td.textContent = value;

            tr.appendChild(td);

        }

        body.appendChild(tr);

    }



    function render(data) {

        const heading = document.querySelector('#activity-monitor h2');

        if (heading) heading.textContent = 'Actividades · ' + dayLabel(data.day);



        const events = (data.events || []).map(e => {

            const obj = e.object || {};

            const offline = obj.camera_online === false;

            return {

                device: e.device_id,

                at: Date.parse(e.received_at),

                code: offline ? '__offline' : (

                    e.event_type === 'HEARTBEAT_STATUS'

                    ? obj.active_stage_code : obj.stage_code

                ),

                reportedDuration: obj.duration_seconds == null

                    ? null : Number(obj.duration_seconds),

                cycle: obj.cycle_id || '',

                type: e.event_type || obj.event_type,

                offline

            };

        }).filter(e => e.device && e.code && Number.isFinite(e.at))

          .sort((a, b) => a.at - b.at);



        // Cada dispositivo mantiene su propia secuencia de actividades.

        const current = new Map();

        const groups = [];







        const recentEnds = new Map();

        for (const event of events) {

            let group = current.get(event.device);



            if (event.type === 'STAGE_END') {

                const key = JSON.stringify([

                    event.device, event.cycle, event.code,

                    event.reportedDuration

                ]);

                const previous = recentEnds.get(key);

                // Agrupar términos iguales recibidos en una ráfaga de reintentos.

                if (previous && event.at - previous.at <= 90000) {

                    previous.group.messages++;

                    previous.at = event.at;

                    continue;

                }



                const seconds = event.reportedDuration;

                const hasDuration = Number.isFinite(seconds) && seconds >= 0;



                if (!(group && !group.closed && group.code === event.code)) {

                    group = {

                        device: event.device,

                        code: event.code,

                        start: hasDuration ? event.at - seconds * 1000 : null,

                        last: event.at,

                        messages: 0,

                        inferred: hasDuration,

                        endOnly: true

                    };

                    groups.push(group);

                }

                group.last = event.at;

                group.end = event.at;

                group.closed = true;

                group.reportedMs = hasDuration ? seconds * 1000 : null;

                group.reason = group.endOnly

                    ? 'Finalizada · inicio no recibido'

                    : 'Finalizada · término reportado';

                group.messages++;

                recentEnds.set(key, { at: event.at, group });

                // Un término sin inicio no cierra otra actividad distinta.

                if (current.get(event.device) === group) {

                    current.delete(event.device);

                }

                continue;

            }



            if (group && !group.closed && group.code === event.code) {

                group.last = event.at;

                group.messages++;

                continue;

            }



            if (group && !group.closed) {

                group.end = event.at;

                group.closed = true;

                group.reason = 'Cambio reportado';

            }

            group = {

                device: event.device, code: event.code,

                start: event.at, last: event.at, end: null,

                closed: false, messages: 1

            };

            groups.push(group);

            current.set(event.device, group);

        }



        const elapsedMs = g => g.reportedMs != null ? g.reportedMs

            : g.start != null ? (g.closed ? g.end : g.last) - g.start : null;

        const elapsedText = g => elapsedMs(g) == null ? 'Sin duración'

            : duration(elapsedMs(g));

        const activityName = code => code === '__offline'

            ? 'Cámara reportada fuera de línea' : label(code);

        const lastEvent = events[events.length - 1];

        const lastGroup = groups.reduce((latest, g) =>

            !latest || g.last >= latest.last ? g : latest, null);



        el('activity-latest').textContent = lastGroup

            ? activityName(lastGroup.code) : 'Sin detecciones para este día';

        el('activity-observed-at').textContent = lastGroup

            ? `Inicio observado: ${(lastGroup.start == null ? 'No recibido' : date(lastGroup.start) + (lastGroup.inferred ? ' · estimado' : ''))} · última detección: ${date(lastGroup.last)}`

            : 'No hay mensajes disponibles.';

        el('activity-duration').textContent = lastGroup

            ? `Duración de la actividad: ${elapsedText(lastGroup)}`

            : 'Duración: —';

        el('activity-camera').textContent =

            'Continuidad asumida entre detecciones consecutivas de la misma actividad. '

            + 'El último tramo no acumula tiempo después del último mensaje.';



        const body = el('activity-rows');

        const table = body.closest('table');

        table.querySelector('thead').innerHTML = `<tr>

            <th>ACTIVIDAD</th><th>DISPOSITIVO</th><th>INICIO · CHILE</th>

            <th>CAMBIO / ÚLTIMA DETECCIÓN</th><th>DURACIÓN</th>

            <th>ESTADO</th><th>MENSAJES</th>

        </tr>`;

        body.replaceChildren();



        for (const g of groups.slice().sort((a, b) => b.start - a.start)) {

            addRow(body, [

                activityName(g.code),

                g.device,

                (g.start == null ? 'No recibido' : date(g.start) + (g.inferred ? ' · estimado' : '')),

                date(g.closed ? g.end : g.last),

                elapsedText(g),

                (g.closed ? (g.reason || 'Cerrada') : 'Sin cierre; hasta última detección')

                + (g.reportedMs != null ? ' · duración reportada' : ''),

                g.messages

            ]);

        }

        if (!groups.length) {

            const td = body.insertRow().insertCell();

            td.colSpan = 7;

            td.textContent = 'Sin detecciones para ' + dayLabel(data.day) + '.';

        }





        // Resumen: mismos tramos y misma duración que la vista de actividades.

        const put = (id, value) => {

            const target = document.getElementById(id);

            if (target) target.textContent = value;

        };

        put('summary-activity-name',

            lastGroup ? activityName(lastGroup.code) : 'Sin detecciones');

        put('summary-activity-time',

            lastGroup ? `Última detección: ${date(lastGroup.last)}` : '—');

        put('summary-activity-duration',

            lastGroup ? elapsedText(lastGroup) : '—');

        put('summary-activity-count', String(groups.length));

        put('summary-activity-heading', 'Actividades · ' + dayLabel(todayChile()));

        put('summary-activity-meta',

            `${events.length} mensajes interpretados · ${groups.length} tramos`);



        const list = document.getElementById('summary-activity-list');

        if (list) {

            list.replaceChildren();

            for (const g of groups.slice().sort((a, b) => b.start - a.start)) {

                const item = document.createElement('div');

                item.className = 'stage';

                const icon = document.createElement('i');

                icon.textContent = g.closed ? '✓' : '◷';



                const info = document.createElement('div');

                const title = document.createElement('b');

                title.textContent = activityName(g.code);

                const detail = document.createElement('small');

                detail.textContent =

                    `${(g.start == null ? 'No recibido' : date(g.start) + (g.inferred ? ' · estimado' : ''))} – ${date(g.closed ? g.end : g.last)}`

                    + (g.closed ? ' · Cerrada' : ' · Hasta última detección');

                info.append(title, detail);



                const elapsed = document.createElement('strong');

                elapsed.textContent = elapsedText(g);

                item.append(icon, info, elapsed);

                list.appendChild(item);

            }

            if (!groups.length) list.textContent = 'Sin actividades para este día.';

        }



        const panel = table.parentElement;

        const notes = panel.querySelectorAll('p');

        if (notes[0]) {

            notes[0].textContent =

                `${dayLabel(data.day)} · ${events.length} mensajes interpretados · `

                + `${groups.length} tramos · consulta de todo el día en hora de Chile.`;

        }

        if (notes[1]) { notes[1].hidden = true;

            notes[1].textContent =

                'Duraciones estimadas con horas de recepción en AWS. '

                + 'Se asume continuidad hasta el siguiente cambio reportado, '

                + 'incluso cuando hay separación entre mensajes. '

                + 'Los cambios no enviados y las demoras pueden alterar la estimación. '

                + 'El primer tramo comienza en la primera observación disponible del día.';

        }

        el('activity-query').textContent =

            `Consulta correcta: ${date(data.generated_at)} · actualización cada 5 s`;

    }



    let busy = false;

    async function refresh() {

        if (busy || !el('activity-monitor')) return;

        busy = true;

        const controller = new AbortController();

        const timeout = setTimeout(() => controller.abort(), 10000);

        try {

            const data = await fetchAPI(

                `/v1/lorawan/linea9-activities-day?day=${todayChile()}`,

                { cache: 'no-store', signal: controller.signal }

            );

            if (!data || !Array.isArray(data.events)) {

                throw new Error('Respuesta no válida');

            }

            render(data);

        } catch (error) {

            el('activity-query').textContent =

                'No se pudo consultar el día completo. Se conservan los datos anteriores. '

                + 'Si acabas de instalar el cambio, falta reiniciar el backend.';

        } finally {

            clearTimeout(timeout);

            busy = false;

        }

    }



    function start() {

        const heading = el('activity-monitor')?.querySelector('h2');

        if (heading) heading.textContent = 'Actividades · ' + dayLabel(todayChile());

        refresh();

        setInterval(refresh, 5000);

    }

    if (document.readyState === 'loading') {

        document.addEventListener('DOMContentLoaded', start, { once: true });

    } else {

        start();

    }

})();

