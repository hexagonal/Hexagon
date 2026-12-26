import Patterns.Bindings.Binding
namespace Schedule
open Ordered Binding
variable {S E A B V : Type}

def next (a : Action S E A) (k : A → S → Action S E B) : Action S E B :=
  match a.result with
  | .ok x => sequence a.events (k x a.state)
  | .expected n => ⟨a.events,a.state,.expected n⟩
  | .fault n => ⟨a.events,a.state,.fault n⟩
  | .diverges => ⟨a.events,a.state,.diverges⟩

def localLet (rhs : Action S E A) (test : A → Attempt V)
    (body : Env V → S → Action S E B) (m : S → Action S E B) :=
  next rhs (fun x s => start (test x) s body (m s))

theorem strict_discard (rhs : Action S E A) (body : Env V → S → Action S E B)
    (m : S → Action S E B) :
    localLet rhs (fun _ => .done (some [])) body m =
      next rhs (fun _ => body []) := rfl

-- 'args' includes evaluation in source order. 'place' maps the finished
-- values into formal order and describes each pattern attempt.
def invoke (args : Action S E A) (place : A → List (Attempt V))
    (body : Env V → S → Action S E B) (m : S → Action S E B) :=
  next args (fun x s => params s (place x) body (m s))

theorem argument_fault (xs : List E) (s : S) (tag : Nat)
    (place : A → List (Attempt V)) (body : Env V → S → Action S E B)
    (m : S → Action S E B) :
    invoke ⟨xs,s,.fault tag⟩ place body m = ⟨xs,s,.fault tag⟩ := rfl

theorem formal_order (xs : List E) (s : S) (a : A)
    (place : A → List (Attempt V)) (tag : Nat) (rest : List (Attempt V))
    (h : place a = .fault tag :: rest)
    (body : Env V → S → Action S E B) (m : S → Action S E B) :
    invoke ⟨xs,s,.ok a⟩ place body m = ⟨xs,s,.fault tag⟩ := by
  simp [invoke,next,h,first_fault,sequence]

-- A list of delayed producer steps. Each transition takes the state left
-- by the preceding body. An empty list models a normally ended prefix.
abbrev Step (S E A : Type) := S → Action S E A

def loop (test : A → Attempt V) (body : Env V → Step S E Unit)
    (m : Step S E Unit) : List (Step S E A) → Step S E Unit
  | [],s => ⟨[],s,.ok ()⟩
  | pull::more,s =>
    localLet (pull s) test (fun env t =>
      next (body env t) (fun _ => loop test body m more)) m

theorem loop_safe (test : A → Attempt V) (h : ∀ x, Safe (test x))
    (body : Env V → Step S E Unit) (m n : Step S E Unit)
    (steps : List (Step S E A)) :
    loop test body m steps = loop test body n steps := by
  induction steps with
  | nil => rfl
  | cons p ps ih =>
    funext s
    simp only [loop,localLet,ih]
    apply congrArg (next (p s))
    funext x t
    exact no_exit (h x) ..

theorem no_pull_after_fault (test : A → Attempt V) (body : Env V → Step S E Unit)
    (m : Step S E Unit) (more : List (Step S E A)) (p : Step S E A)
    (s t : S) (xs : List E) (a : A) (tag : Nat)
    (hp : p s = ⟨xs,t,.ok a⟩) (h : test a = .fault tag) :
    loop test body m (p::more) s = ⟨xs,t,.fault tag⟩ := by
  simp [loop,localLet,hp,next,h,start,resume,sequence]

theorem body_failure (test : A → Attempt V) (body : Env V → Step S E Unit)
    (m : Step S E Unit) (more : List (Step S E A)) (p : Step S E A)
    (s t u : S) (xs ys : List E) (a : A) (env : Env V) (tag : Nat)
    (hp : p s = ⟨xs,t,.ok a⟩) (h : test a = .done (some env))
    (hb : body env t = ⟨ys,u,.expected tag⟩) :
    loop test body m (p::more) s = ⟨xs ++ ys,u,.expected tag⟩ := by
  simp [loop,localLet,hp,next,h,start,resume,hb,sequence]

-- A refutable loop would need an extra choice with observable consequences.
theorem skip_or_fail :
    let xs : List (Step Nat Nat Unit) := [fun s => ⟨[1],s,.ok ()⟩]
    let run := loop (V := Unit) (fun _ => .done none) (fun _ s => ⟨[],s+1,.ok ()⟩)
    run (fun s => ⟨[],s,.ok ()⟩) xs 0 ≠ run (fun s => ⟨[],s,.fault 7⟩) xs 0 := by
  decide
end Schedule
