import { lazyWithReload } from '../../utils/lazyWithReload';
import type { WidgetType } from '../../types';
import { SwitchWidget } from './SwitchWidget';
import { ValueWidget } from './ValueWidget';
import { DimmerWidget } from './DimmerWidget';
import { ThermostatWidget } from './ThermostatWidget';
import { ListWidget } from './ListWidget';
import { ClockWidget } from './ClockWidget';
import { CalendarWidget } from './CalendarWidget';
import { HeaderWidget } from './HeaderWidget';
// GroupWidget imports WidgetFrame (circular) — safe because it's only used inside render functions
import { GroupWidget } from './GroupWidget';
import { DeviceCardWidget } from './DeviceCardWidget';
import { EvccWidget } from './EvccWidget';
import { WeatherWidget } from './WeatherWidget';
import { GaugeWidget } from './GaugeWidget';
import { CameraWidget } from './CameraWidget';
import { AutoListWidget } from './AutoListWidget';
import { ImageWidget } from './ImageWidget';
import { IframeWidget } from './IframeWidget';
import { FillWidget } from './FillWidget';
import { TrashWidget } from './TrashWidget';
import { TrashScheduleWidget } from './TrashScheduleWidget';
import { ShutterWidget } from './ShutterWidget';
import { JsonTableWidget } from './JsonTableWidget';
import { HtmlWidget } from './HtmlWidget';
import { WebComponentWidget } from './WebComponentWidget';
import { WindowContactWidget } from './WindowContactWidget';
import { LockWidget } from './LockWidget';
import { BinarySensorWidget } from './BinarySensorWidget';
import { StateImageWidget } from './StateImageWidget';
import { DatePickerWidget } from './DatePickerWidget';
import { MediaplayerWidget } from './MediaplayerWidget';
import { SliderWidget } from './SliderWidget';
import { UniversalWidget } from './UniversalWidget';
import { EnumWidget } from './EnumWidget';
import { LightWidget } from './LightWidget';
import { CarouselWidget } from './CarouselWidget';
import { PanelsWidget } from './PanelsWidget';
import { KnobWidget } from './KnobWidget';
import { TimerWidget } from './TimerWidget';
import { CountdownWidget } from './CountdownWidget';
import { AdapterStatusWidget } from './AdapterStatusWidget';
import { ScriptStatusWidget } from './ScriptStatusWidget';
import { AdapterLogsWidget } from './AdapterLogsWidget';
import { InputWidget } from './InputWidget';
import { AlarmWidget } from './AlarmWidget';
import { ChipsWidget } from './ChipsWidget';
import { EnergiebilanzWidget } from './EnergiebilanzWidget';
import { PaybackWidget } from './PaybackWidget';
import { EnergyFlowWidget } from './EnergyFlowWidget';
import { HttpRequestWidget } from './HttpRequestWidget';
import { ButtonWidget } from './ButtonWidget';
import { StatusOverviewWidget } from './StatusOverviewWidget';
import { MirrorWidget } from './MirrorWidget';
import { MessagesWidget } from './MessagesWidget';
import { MenuWidget } from './MenuWidget';

// Chart widgets are heavy (recharts ~380 KB, echarts ~1.1 MB) — lazy-loaded so
// dashboards without charts skip the cost. Consumers must render these inside
// a <Suspense> boundary.
const ChartWidget = lazyWithReload(() => import('./ChartWidget').then((m) => ({ default: m.ChartWidget })));
const ClimateWidget = lazyWithReload(() => import('./ClimateWidget').then((m) => ({ default: m.ClimateWidget })));
const AirControlWidget = lazyWithReload(() =>
    import('./AirControlWidget').then((m) => ({ default: m.AirControlWidget })),
);
const EChartWidget = lazyWithReload(() => import('./EChartWidget').then((m) => ({ default: m.EChartWidget })));
const EChartsPresetWidget = lazyWithReload(() =>
    import('./EChartsPresetWidget').then((m) => ({ default: m.EChartsPresetWidget })),
);
// MapWidget is heavy (leaflet) — lazy-loaded like the chart widgets.
const MapWidget = lazyWithReload(() => import('./MapWidget').then((m) => ({ default: m.MapWidget })));
// LoadTimesWidget pulls in recharts — lazy-load it like the other chart widgets.
const HistoryTableWidget = lazyWithReload(() =>
    import('./HistoryTableWidget').then((m) => ({ default: m.HistoryTableWidget })),
);
const SlideshowWidget = lazyWithReload(() => import('./SlideshowWidget').then((m) => ({ default: m.SlideshowWidget })));
const FeedWidget = lazyWithReload(() => import('./FeedWidget').then((m) => ({ default: m.FeedWidget })));
const ScenesWidget = lazyWithReload(() => import('./ScenesWidget').then((m) => ({ default: m.ScenesWidget })));
const AutomationWidget = lazyWithReload(() =>
    import('./AutomationWidget').then((m) => ({ default: m.AutomationWidget })),
);
const AnnouncementsWidget = lazyWithReload(() =>
    import('./AnnouncementsWidget').then((m) => ({ default: m.AnnouncementsWidget })),
);
const LoadTimesWidget = lazyWithReload(() => import('./LoadTimesWidget').then((m) => ({ default: m.LoadTimesWidget })));

export function getWidgetMap() {
    return {
        switch: SwitchWidget,
        value: ValueWidget,
        dimmer: DimmerWidget,
        thermostat: ThermostatWidget,
        chart: ChartWidget,
        list: ListWidget,
        clock: ClockWidget,
        calendar: CalendarWidget,
        header: HeaderWidget,
        group: GroupWidget,
        echart: EChartWidget,
        evcc: EvccWidget,
        weather: WeatherWidget,
        gauge: GaugeWidget,
        camera: CameraWidget,
        autolist: AutoListWidget,
        image: ImageWidget,
        iframe: IframeWidget,
        fill: FillWidget,
        trash: TrashWidget,
        trashSchedule: TrashScheduleWidget,
        shutter: ShutterWidget,
        jsontable: JsonTableWidget,
        html: HtmlWidget,
        webcomponent: WebComponentWidget,
        windowcontact: WindowContactWidget,
        lock: LockWidget,
        binarysensor: BinarySensorWidget,
        stateimage: StateImageWidget,
        echartsPreset: EChartsPresetWidget,
        datepicker: DatePickerWidget,
        mediaplayer: MediaplayerWidget,
        slider: SliderWidget,
        climate: ClimateWidget,
        aircontrol: AirControlWidget,
        universal: UniversalWidget,
        enum: EnumWidget,
        light: LightWidget,
        carousel: CarouselWidget,
        panels: PanelsWidget,
        knob: KnobWidget,
        timer: TimerWidget,
        countdown: CountdownWidget,
        adapterstatus: AdapterStatusWidget,
        scriptstatus: ScriptStatusWidget,
        adapterlogs: AdapterLogsWidget,
        input: InputWidget,
        alarm: AlarmWidget,
        chips: ChipsWidget,
        energiebilanz: EnergiebilanzWidget,
        payback: PaybackWidget,
        energyflow: EnergyFlowWidget,
        httpRequest: HttpRequestWidget,
        button: ButtonWidget,
        map: MapWidget,
        statusoverview: StatusOverviewWidget,
        loadtimes: LoadTimesWidget,
        mirror: MirrorWidget,
        messages: MessagesWidget,
        menu: MenuWidget,
        devicecard: DeviceCardWidget,
        historytable: HistoryTableWidget,
        scenes: ScenesWidget,
        automation: AutomationWidget,
        announcements: AnnouncementsWidget,
        slideshow: SlideshowWidget,
        feed: FeedWidget,
        // `satisfies` makes a missing widget type a build error instead of a
        // "Unbekannter Widget-Typ" notice in mirrors, popups and tab embeds.
    } as const satisfies Record<WidgetType, unknown>;
}

export type WidgetMap = ReturnType<typeof getWidgetMap>;
