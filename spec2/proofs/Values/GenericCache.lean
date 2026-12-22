import Foundations.Defaults.Fundamental
namespace Param.Cache

-- One private cache, finite histories of calls with evaluated arguments.
-- No recursive re-entry or externally visible cache handles in this model.
abbrev Table (K V : Type) := List (K × V)
def lookup (same : K → K → Bool) (x : K) : Table K V → Option V
  | [] => none
  | (k,v)::rest => if same x k then some v else lookup same x rest

def agrees (R : A → B → Prop) (f : A → A → Bool) (g : B → B → Bool) :=
  ∀ {a b x y}, R a b → R x y → f a x = g b y

variable {R : A → B → Prop} {S : X → Y → Prop}
variable {f : A → A → Bool} {g : B → B → Bool}
abbrev sameTable (R : A → B → Prop) (S : X → Y → Prop) :=
  Bridge.Each (Observe.both R S)

theorem lookupLaw (keys : agrees R f g) (arg : R a b)
    (table : sameTable R S xs ys) :
    Observe.OptRel S (lookup f a xs) (lookup g b ys) := by
  induction table with
  | nil => exact .none
  | @cons x y _ _ h _ ih =>
    rcases x with ⟨i,x⟩
    rcases y with ⟨j,y⟩
    have r : R i j := h.1
    simp only [lookup,keys arg r]
    split
    · exact .some h.2
    · exact ih

-- A recoverable observation of the result; faults are recorded externally
-- for testing the next call. They do not install entries. 'more' remains
-- unfinished, so subsequent calls in the same history are never reached.
abbrev Answer (X : Type) := Except Error X
def observe (k : A) (t : Table A X) : Run X → Run (Answer X × Table A X)
  | .ret v => .ret (.ok v, (k,v)::t)
  | .fail e => .ret (.error e, t)
  | .more => .more
  | .emit e n => .emit e (observe k t n)

inductive answers (S : X → Y → Prop) : Answer X → Answer Y → Prop
  | ok : S x y → answers S (.ok x) (.ok y)
  | error : answers S (.error e) (.error e)

theorem miss (arg : R a b) (table : sameTable R S xs ys)
    (out : Sim .exact S u v) :
    Sim .exact (Observe.both (answers S) (sameTable R S)) (observe a xs u) (observe b ys v) := by
  induction out with
  | ret p => exact .ret ⟨.ok p, Bridge.Each.cons ⟨arg,p⟩ table⟩
  | fail => exact .ret ⟨.error,table⟩
  | more => exact .more
  | emit _ ih => exact .emit ih
  | extend e => contradiction

def memo (same : A → A → Bool) (body : A → Run X) (t : Table A X) (x : A) :=
  match lookup same x t with
  | some v => Run.ret (Except.ok v,t)
  | none => observe x t (body x)

theorem one (keys : agrees R f g) {u : A → Run X} {v : B → Run Y}
    (body : ∀ x y, R x y → Sim .exact S (u x) (v y))
    (arg : R a b) (table : sameTable R S xs ys) :
    Sim .exact (Observe.both (answers S) (sameTable R S)) (memo f u xs a) (memo g v ys b) := by
  have h := lookupLaw (R := R) (S := S) (f := f) (g := g) keys arg table
  unfold memo
  generalize lookup f a xs = x at *
  generalize lookup g b ys = y at *
  cases h with
  | none => exact miss arg table (body _ _ arg)
  | some s => exact .ret ⟨.ok s,table⟩

def history (same : A → A → Bool) (body : A → Run X) (t : Table A X) :
    List A → Run (List (Answer X))
  | [] => .ret []
  | x::xs => seqR (memo same body t x) fun r =>
      seqR (history same body r.2 xs) fun rest => .ret (r.1::rest)

theorem historyLaw (keys : agrees R f g) {u : A → Run X} {v : B → Run Y}
    (body : ∀ x y, R x y → Sim .exact S (u x) (v y))
    (args : Bridge.Each R as bs) (table : sameTable R S xs ys) :
    Sim .exact (Bridge.Each (answers S)) (history f u xs as) (history g v ys bs) := by
  induction args generalizing xs ys with
  | nil => exact .ret .nil
  | cons arg _ ih =>
    simp only [history]
    exact seqSim (one (R := R) (S := S) (f := f) (g := g) keys body arg table) fun _ _ p =>
      seqSim (ih p.2) fun _ _ z => .ret (Bridge.Each.cons p.1 z)

-- Agreement propagates through absent Options even for unrelated payloads.
def optSame (s : A → A → Bool) : Option A → Option A → Bool
  | none,none => true
  | some x,some y => s x y
  | _,_ => false

theorem absent (f : A → A → Bool) (g : B → B → Bool) :
    agrees (Observe.OptRel (fun (_ : A) (_ : B) => False)) (optSame f) (optSame g) := by
  intro _ _ _ _ p q
  cases p <;> cases q <;> first | rfl | contradiction
end Param.Cache
