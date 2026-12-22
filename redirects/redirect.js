// The site has one address. Everything that reaches this Worker goes there, to the same page.
export default {
  fetch(request) {
    const { pathname, search } = new URL(request.url);
    return Response.redirect(`https://funengtools.com${pathname}${search}`, 301);
  },
};
