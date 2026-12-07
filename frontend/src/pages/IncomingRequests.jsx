
import { useEffect, useState } from 'react';
import './IncomingRequests.css';

function IncomingRequests() {

    const [requests, setRequests] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');
    const [updating, setUpdating] = useState(false);
    const [filter, setFilter] = useState('All');

    const token = localStorage.getItem('token');

    // Retrieve incoming requests from the backend
    useEffect(() => {

        const fetchRequests = async () => {
            try {
                const response = await fetch(
                    'http://localhost:3000/api/session-requests/incoming',
                    {
                        headers: {
                            Authorization: `Bearer ${token}`
                        }
                    }
                );

                const data = await response.json();

                if (!response.ok) {
                    throw new Error(data.message);
                }

                setRequests(data.requests);

            } catch (err) {
                setError(err.message);
            } finally {
                setLoading(false);
            }
        };

        fetchRequests();

    }, [token]);

    // Accept, reject or complete a request
    const updateStatus = async (id, status) => {

        setError('');
        setMessage('');
        setUpdating(true);

        try {
            const response = await fetch(
                `http://localhost:3000/api/session-requests/${id}/status`,
                {
                    method: 'PATCH',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${token}`
                    },
                    body: JSON.stringify({ status })
                }
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.message);
            }

            setRequests(previous =>
                previous.map(request =>
                    request._id === id
                        ? {
                            ...request,
                            status: data.request.status
                        }
                        : request
                )
            );

            setMessage(data.message);

        } catch (err) {
            setError(err.message);
        } finally {
            setUpdating(false);
        }
    };

    // Filter requests by their status
    const filteredRequests = requests.filter(request =>
        filter === 'All' || request.status === filter
    );

    if (loading) {
        return <p>Loading requests...</p>;
    }

    return (
        <div className="incoming-requests">

            <h1>Incoming Requests</h1>

            <p>Manage your tutoring session requests.</p>

            {error && (
                <p className="request-error">{error}</p>
            )}

            {message && (
                <p className="request-success">{message}</p>
            )}

            <div className="request-summary">

                <div>
                    <h3>Pending</h3>
                    <p>
                        {requests.filter(r =>
                            r.status === 'Pending'
                        ).length}
                    </p>
                </div>

                <div>
                    <h3>Accepted</h3>
                    <p>
                        {requests.filter(r =>
                            r.status === 'Accepted'
                        ).length}
                    </p>
                </div>

                <div>
                    <h3>Completed</h3>
                    <p>
                        {requests.filter(r =>
                            r.status === 'Completed'
                        ).length}
                    </p>
                </div>

            </div>

            <label htmlFor="status-filter">Filter by status: </label>

            <select
                id="status-filter"
                value={filter}
                onChange={e => setFilter(e.target.value)}
            >
                <option>All</option>
                <option>Pending</option>
                <option>Accepted</option>
                <option>Rejected</option>
                <option>Completed</option>
                <option>Cancelled</option>
            </select>

            {filteredRequests.length === 0 && !error && (
                <p>No incoming requests found.</p>
            )}

            {filteredRequests.map(request => (

                <div
                    className="request-card"
                    key={request._id}
                >

                    <h2>{request.listing?.title}</h2>

                    <p>Student: {request.student?.name}</p>

                    <p>Email: {request.student?.email}</p>

                    <p>Subject: {request.listing?.subject}</p>

                    <p>Mode: {request.listing?.mode}</p>

                    <p>
                        Date: {new Date(
                            request.scheduledAt
                        ).toLocaleString()}
                    </p>

                    <p>
                        Message: {request.message || 'No message'}
                    </p>

                    <span className={
                        `request-status ${request.status.toLowerCase()}`
                    }>
                        {request.status}
                    </span>

                    <div className="request-actions">

                        {request.status === 'Pending' && (
                            <>
                                <button
                                    className="accept-button"
                                    disabled={updating}
                                    onClick={() =>
                                        updateStatus(
                                            request._id,
                                            'Accepted'
                                        )
                                    }
                                >
                                    Accept
                                </button>

                                <button
                                    className="reject-button"
                                    disabled={updating}
                                    onClick={() =>
                                        updateStatus(
                                            request._id,
                                            'Rejected'
                                        )
                                    }
                                >
                                    Reject
                                </button>
                            </>
                        )}

                        {request.status === 'Accepted' && (
                            <button
                                className="complete-button"
                                disabled={updating}
                                onClick={() =>
                                    updateStatus(
                                        request._id,
                                        'Completed'
                                    )
                                }
                            >
                                Mark as Completed
                            </button>
                        )}

                    </div>

                </div>
            ))}

        </div>
    );
}

export default IncomingRequests;
