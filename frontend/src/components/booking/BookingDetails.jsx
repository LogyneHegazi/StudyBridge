import { TutorAvatar as BookingAvatar, ListingMode } from '../listings/ListingMeta';
import Icon from '../ui/Icon';
import StatusBadge from '../ui/StatusBadge';

const dayFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'full' });
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
const dateTimeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function BookingSchedule({ startsAt, endsAt }) {
    const start = startsAt ? new Date(startsAt) : null;
    const end = endsAt ? new Date(endsAt) : null;
    const validStart = start && Number.isFinite(start.getTime());
    const validEnd = end && Number.isFinite(end.getTime());

    return (
        <div className="booking-schedule">
            <Icon name="calendar" />
            <dl>
                <div><dt>Scheduled date</dt><dd>{validStart ? dayFormat.format(start) : 'Unavailable'}</dd></div>
                <div><dt>Start</dt><dd>{validStart ? <time dateTime={start.toISOString()}>{timeFormat.format(start)}</time> : 'Unavailable'}</dd></div>
                <div><dt>End</dt><dd>{validEnd ? <time dateTime={end.toISOString()}>
                    {validStart && start.toDateString() === end.toDateString() ? timeFormat.format(end) : dateTimeFormat.format(end)}
                </time> : 'Unavailable'}</dd></div>
            </dl>
        </div>
    );
}

export default function BookingDetails({ listing, status, person, role, startsAt, endsAt, contact }) {
    return (
        <>
            <header className="booking-card-heading">
                <div>
                    <h2>{listing?.title || 'Tutoring session'}</h2>
                    <div className="booking-meta">
                        <span className="listing-subject">{listing?.subject || 'Subject unavailable'}</span>
                        {listing?.mode ? <ListingMode mode={listing.mode} /> : <span>Mode unavailable</span>}
                    </div>
                </div>
                <StatusBadge status={status} />
            </header>
            <div className="booking-person">
                <BookingAvatar name={person?.name} />
                <div>
                    <p className="booking-person-role">{role}</p>
                    <p><strong>{person?.name || `${role} unavailable`}</strong></p>
                    {contact && <p>{person?.email || 'Email unavailable'}</p>}
                </div>
            </div>
            <BookingSchedule startsAt={startsAt} endsAt={endsAt} />
        </>
    );
}
