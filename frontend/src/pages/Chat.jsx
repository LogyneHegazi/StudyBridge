
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { io } from 'socket.io-client';
import './Chat.css';

const API_URL = 'http://localhost:3000';

function Chat() {
    const { sessionRequestId } = useParams();

    const [conversation, setConversation] = useState(null);
    const [messages, setMessages] = useState([]);
    const [content, setContent] = useState('');
    const [loading, setLoading] = useState(true);
    const [sending, setSending] = useState(false);
    const [error, setError] = useState('');

    const socketRef = useRef(null);
    const messagesEndRef = useRef(null);

    const token = localStorage.getItem('token');
    const currentUser = JSON.parse(localStorage.getItem('user') || 'null');

    useEffect(() => {
        if (!token || !sessionRequestId) {
            setError('Please log in to access this conversation.');
            setLoading(false);
            return;
        }

        let active = true;
        let socket;

        const loadChat = async () => {
            try {
                const conversationResponse = await fetch(
                    `${API_URL}/api/messages/request/${sessionRequestId}`,
                    {
                        headers: {
                            Authorization: `Bearer ${token}`
                        }
                    }
                );

                const conversationData = await conversationResponse.json();

                if (!conversationResponse.ok) {
                    throw new Error(
                        conversationData.message || 'Could not load conversation'
                    );
                }

                if (!active) return;

                const currentConversation = conversationData.conversation;
                setConversation(currentConversation);

                const messagesResponse = await fetch(
                    `${API_URL}/api/messages/conversations/${currentConversation._id}`,
                    {
                        headers: {
                            Authorization: `Bearer ${token}`
                        }
                    }
                );

                const messagesData = await messagesResponse.json();

                if (!messagesResponse.ok) {
                    throw new Error(
                        messagesData.message || 'Could not load messages'
                    );
                }

                if (!active) return;

                setMessages(messagesData.messages || []);

                socket = io(API_URL, {
                    auth: { token }
                });

                socketRef.current = socket;

                socket.on('connect', () => {
                    socket.emit(
                        'conversation:join',
                        currentConversation._id,
                        (result) => {
                            if (!result?.success) {
                                setError(result?.message || 'Could not join chat');
                            }
                        }
                    );
                });

                socket.on('connect_error', () => {
                    setError('Could not connect to chat. Please check your login.');
                });

                socket.on('message:new', (newMessage) => {
                    if (!active) return;

                    setMessages((previous) => {
                        if (previous.some((message) => message._id === newMessage._id)) {
                            return previous;
                        }

                        return [...previous, newMessage];
                    });
                });

            } catch (err) {
                if (active) {
                    setError(err.message || 'Something went wrong.');
                }
            } finally {
                if (active) setLoading(false);
            }
        };

        loadChat();

        return () => {
            active = false;

            if (socket) {
                socket.disconnect();
            }

            socketRef.current = null;
        };
    }, [sessionRequestId, token]);

    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({
            behavior: 'smooth'
        });
    }, [messages]);

    const sendMessage = (event) => {
        event.preventDefault();

        const trimmedContent = content.trim();

        if (!trimmedContent || !conversation || !socketRef.current?.connected) {
            return;
        }

        setSending(true);
        setError('');

        socketRef.current.emit(
            'message:send',
            {
                conversationId: conversation._id,
                content: trimmedContent
            },
            (result) => {
                setSending(false);

                if (!result?.success) {
                    setError(result?.message || 'Message could not be sent.');
                    return;
                }

                setContent('');
            }
        );
    };

    if (loading) {
        return <div className="chat-loading">Loading conversation...</div>;
    }

    if (error && !conversation) {
        return <div className="chat-error">{error}</div>;
    }

    return (
        <main className="chat-page">
            <section className="chat-container">
                <header className="chat-header">
                    <div>
                        <h2>Messages</h2>
                        <p>StudyBridge private chat</p>
                    </div>
                    <span className="chat-status">In conversation</span>
                </header>

                <div className="chat-messages">
                    {messages.length === 0 ? (
                        <div className="empty-chat">
                            <h3>Start your conversation!</h3>
                            <p>Send your first message below.</p>
                        </div>
                    ) : (
                        messages.map((message) => {
                            const senderId =
                                typeof message.sender === 'object'
                                    ? message.sender?._id
                                    : message.sender;

                            const isMine =
                                senderId?.toString() === currentUser?._id?.toString() ||
                                senderId?.toString() === currentUser?.id?.toString();

                            return (
                                <div
                                    key={message._id}
                                    className={`chat-message ${isMine ? 'my-message' : 'other-message'}`}
                                >
                                    <span className="message-sender">
                                        {isMine
                                            ? 'You'
                                            : message.sender?.name || 'Other participant'}
                                    </span>

                                    <p>{message.content}</p>

                                    <time>
                                        {new Date(message.createdAt).toLocaleTimeString([], {
                                            hour: '2-digit',
                                            minute: '2-digit'
                                        })}
                                    </time>
                                </div>
                            );
                        })
                    )}

                    <div ref={messagesEndRef} />
                </div>

                {error && <p className="chat-inline-error">{error}</p>}

                <form className="chat-input-area" onSubmit={sendMessage}>
                    <input
                        type="text"
                        value={content}
                        onChange={(event) => setContent(event.target.value)}
                        placeholder="Write your message..."
                        maxLength={2000}
                        disabled={sending}
                    />

                    <button
                        type="submit"
                        disabled={!content.trim() || sending}
                    >
                        {sending ? 'Sending...' : 'Send'}
                    </button>
                </form>
            </section>
        </main>
    );
}

export default Chat;

