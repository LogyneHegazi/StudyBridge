import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { io } from 'socket.io-client';
import { TutorAvatar } from '../components/listings/ListingMeta';
import Alert from '../components/ui/Alert';
import Icon from '../components/ui/Icon';
import PageHeader from '../components/ui/PageHeader';
import PageState from '../components/ui/PageState';
import { useActivity } from '../components/activityContext';
import { getSavedUser } from '../services/auth';
import './Chat.css';

const API_URL = 'http://localhost:3000';

// Handle both a plain sender ID and a populated user object from MongoDB.
function senderId(message) {
    return typeof message.sender === 'object' ? message.sender?._id : message.sender;
}

// Use the booking ID and token to open a chat. The current user and navigation context label the conversation.
function ConversationChat({ sessionRequestId, token, currentUser, context }) {
    // Keep the room, stored messages and unsent draft separate so an incoming message preserves typing.
    const [conversation, setConversation] = useState(null);
    const [messages, setMessages] = useState([]);
    const [content, setContent] = useState('');
    // Distinguish an initial history failure from a live connection or send problem.
    const [loading, setLoading] = useState(true);
    const [sending, setSending] = useState(false);
    const [error, setError] = useState('');
    const [historyError, setHistoryError] = useState('');
    const [connection, setConnection] = useState('Connecting');

    // Refs retain the live connection and outstanding attempt without making every socket change redraw the page.
    const socketRef = useRef(null);
    const pendingSend = useRef(null);
    // Keep the panel and transcript elements available for resizing and scroll control.
    const chatRef = useRef(null);
    const transcriptRef = useRef(null);
    const followMessages = useRef(true);
    const userId = currentUser?._id ?? currentUser?.id;
    const { refreshActivity } = useActivity();

    // Start a fresh connection when the booking or login changes and discard work from the previous chat.
    useEffect(() => {
        const controller = new AbortController();
        let socket;

        // Open the authorized conversation, load its history and connect for live updates.
        async function loadChat() {
            try {
                const options = { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal };
                // The URL gives a booking ID. The first request resolves it to the private conversation ID.
                const conversationResponse = await fetch(`${API_URL}/api/messages/request/${sessionRequestId}`, options);
                const conversationData = await conversationResponse.json();
                if (!conversationResponse.ok) throw new Error(conversationData.message || 'Could not load conversation.');
                if (controller.signal.aborted) return;

                const current = conversationData.conversation;
                setConversation(current);
                // Read stored messages over HTTP before subscribing to new messages over the socket.
                const historyResponse = await fetch(`${API_URL}/api/messages/conversations/${current._id}`, options);
                const history = await historyResponse.json();
                if (!historyResponse.ok) throw new Error(history.message || 'Could not load messages.');
                if (controller.signal.aborted) return;

                setMessages(history.messages || []);
                socket = io(API_URL, { auth: { token } });
                socketRef.current = socket;

                // A connection can reopen after a network interruption, so join the room on every connection.
                socket.on('connect', () => {
                    setConnection('Connecting');
                    // Wait for the server to check membership before enabling the send button.
                    socket.emit('conversation:join', current._id, result => {
                        if (controller.signal.aborted || !socket.connected) return;
                        if (!result?.success) {
                            setConnection('Disconnected');
                            setError(result?.message || 'Could not join chat.');
                            return;
                        }
                        setConnection('Connected');
                        refreshActivity();
                        setError(previous => previous === 'Could not connect to chat. Please check your login.' ? '' : previous);
                    });
                });

                // Release an unfinished send and warn the user if the connection drops before confirmation.
                socket.on('disconnect', () => {
                    if (controller.signal.aborted) return;
                    setConnection('Disconnected');
                    if (pendingSend.current) {
                        pendingSend.current = null;
                        setSending(false);
                        setError('The connection was interrupted before the message was confirmed.');
                    }
                });

                // Report a failed handshake separately from errors while loading older messages.
                socket.on('connect_error', () => {
                    if (controller.signal.aborted) return;
                    setConnection('Disconnected');
                    setError('Could not connect to chat. Please check your login.');
                });

                // A live event can arrive for either participant, including the sender.
                socket.on('message:new', newMessage => {
                    if (controller.signal.aborted) return;
                    // The chat is open, so a message from the other person is seen straight away.
                    if (String(senderId(newMessage)) !== String(userId)) {
                        socket.emit('conversation:read', current._id, () => refreshActivity());
                    }
                    // Compare IDs to avoid rendering the same stored message twice.
                    setMessages(previous => previous.some(message => message._id === newMessage._id)
                        ? previous : [...previous, newMessage]);
                });
            } catch (error) {
                if (!controller.signal.aborted) setHistoryError(error.message || 'Something went wrong.');
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        }

        loadChat();
        // Cancel pending HTTP work and leave the socket when this chat is replaced or closed.
        return () => {
            controller.abort();
            pendingSend.current = null;
            socketRef.current = null;
            socket?.disconnect();
        };
    }, [sessionRequestId, token, userId, refreshActivity]);

    // Scroll to the latest message only if the reader is following the conversation.
    useEffect(() => {
        const transcript = transcriptRef.current;
        if (transcript && followMessages.current) transcript.scrollTop = transcript.scrollHeight;
    }, [messages, loading]);

    // Adapt the panel to viewport changes such as the mobile keyboard appearing.
    useEffect(() => {
        const viewport = window.visualViewport;
        const panel = chatRef.current;
        if (!viewport || !panel) return;

        // Fit the chat transcript into the remaining screen space when the viewport changes.
        function resizePanel() {
            panel.style.setProperty('--chat-viewport-height', `${viewport.height}px`);
            const transcript = transcriptRef.current;
            if (transcript && followMessages.current) transcript.scrollTop = transcript.scrollHeight;
        }

        resizePanel();
        viewport.addEventListener('resize', resizePanel);
        return () => viewport.removeEventListener('resize', resizePanel);
    }, [loading, historyError]);

    // Submit the draft through the socket and wait for the server to acknowledge the attempt.
    function sendMessage(event) {
        event.preventDefault();
        const message = content.trim();
        const socket = socketRef.current;
        if (!message || !conversation || !socket?.connected || connection !== 'Connected' || pendingSend.current) return;

        const attempt = {};
        pendingSend.current = attempt;
        setSending(true);
        setError('');
        // Only the matching acknowledgement may finish this send attempt.
        socket.emit('message:send', { conversationId: conversation._id, content: message }, result => {
            if (pendingSend.current !== attempt) return;
            pendingSend.current = null;
            setSending(false);
            if (!result?.success) {
                setError(result?.message || 'Message could not be sent.');
                return;
            }
            setContent('');
        });
    }

    const tutorId = typeof conversation?.tutor === 'object' ? conversation.tutor?._id : conversation?.tutor;
    const fromTutor = context?.from === '/incoming-requests' || (tutorId != null && String(tutorId) === String(userId));
    const fromInbox = context?.from === '/messages';
    const backTo = fromInbox ? '/messages' : fromTutor ? '/incoming-requests' : '/my-sessions';
    const returnLink = <Link className="ui-button ui-button--outline chat-back" to={backTo}>
        <Icon name="arrowLeft" /> {fromInbox ? 'Messages' : fromTutor ? 'Incoming Requests' : 'My Sessions'}
    </Link>;
    const otherName = context?.participantName || messages.find(message =>
        senderId(message) != null && String(senderId(message)) !== String(userId) && message.sender?.name)?.sender.name;

    if (loading || historyError) {
        return (
            <div className="chat-page">
                <PageHeader title="Messages" actions={returnLink} />
                {historyError
                    ? <PageState kind="error" title="Conversation unavailable" description={historyError} />
                    : <PageState kind="loading" title="Loading conversation…" />}
            </div>
        );
    }

    return (
        <div className="chat-page">
            <section className="ui-card chat-container" aria-labelledby="chat-heading" ref={chatRef}>
                <header className="chat-header">
                    <div className="chat-identity">
                        <TutorAvatar name={otherName} />
                        <div>
                            <h1 id="chat-heading">{otherName || 'Session messages'}</h1>
                            {context?.listingTitle && <p>{context.listingTitle}</p>}
                        </div>
                    </div>
                    <div className="chat-header-actions">
                        <span className={`chat-status chat-status--${connection.toLowerCase()}`} role="status">{connection}</span>
                        {returnLink}
                    </div>
                </header>

                {/* Stay near the newest message unless the reader has scrolled up to review earlier messages. */}
                <div className="chat-messages" ref={transcriptRef} role="log" aria-label="Messages" tabIndex={0}
                    onScroll={event => {
                        const transcript = event.currentTarget;
                        followMessages.current = transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight < 40;
                    }}>
                    {/* Offer a prompt for a new chat or render the saved conversation in order. */}
                    {messages.length === 0 ? (
                        <PageState title="No messages yet" description="Send a message to start the conversation." />
                    ) : messages.map(message => {
                        // Compare sender IDs to decide which side of the conversation this message belongs on.
                        const sender = senderId(message);
                        const isMine = sender != null && String(sender) === String(userId);
                        const date = new Date(message.createdAt);

                        return (
                            <article className={`chat-message ${isMine ? 'my-message' : 'other-message'}`} key={message._id}>
                                <span className="message-sender">{isMine ? 'You' : message.sender?.name || otherName || 'Other participant'}</span>
                                <p>{message.content}</p>
                                {Number.isFinite(date.getTime()) && (
                                    <time dateTime={date.toISOString()} title={date.toLocaleString()}>
                                        {date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                    </time>
                                )}
                            </article>
                        );
                    })}
                </div>

                <div className="chat-composer">
                    {error && <Alert tone="error">{error}</Alert>}
                    {/* Keep the draft in React while the socket confirms delivery. */}
                    <form className="chat-input-area" onSubmit={sendMessage}>
                        <div className="ui-field">
                            <label htmlFor="chat-message">Message</label>
                            <input id="chat-message" type="text" value={content} onChange={event => setContent(event.target.value)}
                                placeholder="Write your message…" maxLength={2000} disabled={sending} />
                        </div>
                        <button className="ui-button" type="submit" disabled={!content.trim() || sending || connection !== 'Connected'}>
                            <Icon name="send" />{sending ? 'Sending…' : 'Send'}
                        </button>
                    </form>
                </div>
            </section>
        </div>
    );
}

// Read the booking from the URL and pass the signed-in user's details to the conversation view.
export default function Chat() {
    const { sessionRequestId } = useParams();
    const { state } = useLocation();
    const token = localStorage.getItem('token');
    const currentUser = getSavedUser();

    if (!token || !sessionRequestId) {
        return <PageState kind="error" title="Conversation unavailable" description="Please log in to access this conversation." />;
    }
    return <ConversationChat key={sessionRequestId} sessionRequestId={sessionRequestId}
        token={token} currentUser={currentUser} context={state} />;
}
