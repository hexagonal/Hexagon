import Foundations.Defaults.Consequences
namespace Param
open Observe (Ops Compatible)

-- Only operations are visible, never dictionary identity. The three
-- slots model one operation apiece. A body may use any subset.
abbrev Dict := [Ty.arr (.pair .hole .hole) .bool,
                Ty.arr (.pair .hole .hole) .order,
                Ty.arr .hole .text]

def liftOut : Observe.Out A → Run A
  | .ok a => .ret a
  | .fault s => .fail ⟨.fault, 0, s⟩
  | .diverge => .more

def eqMethod (f : Ops A) (x : A × A) := liftOut (f.eq x.1 x.2)
def cmpMethod (f : Ops A) (x : A × A) := liftOut (f.cmp x.1 x.2)
def displayMethod (f : Ops A) (x : A) := liftOut (f.display x)

def dict (f : Ops A) : Env A Dict :=
  push (a := .arr (.pair .hole .hole) .bool)
    (push (a := .arr (.pair .hole .hole) .order)
      (push (a := .arr .hole .text) (nilEnv A) (displayMethod f))
      (cmpMethod f)) (eqMethod f)

theorem sameOut (x y : Observe.Out A) (h : x = y) :
    Sim m Eq (liftOut x) (liftOut y) := by
  subst y
  cases x with
  | ok => exact .ret rfl
  | fault => exact .fail
  | diverge => exact .more

theorem evidence {f : Ops A} {g : Ops B} {R : A → B → Prop} (h : Compatible R f g) :
    EnvRel m R (dict f) (dict g) := by
  unfold dict
  apply extend
  · apply extend
    · apply extend
      · intro _ i; cases i
      · intro x y p
        exact sameOut _ _ (h.display p)
    · intro x y p
      exact sameOut _ _ (h.cmp p.1 p.2)
  · intro x y p
    exact sameOut _ _ (h.eq p.1 p.2)

-- Any helper in the typed syntax is a compatible consumer. No separate
-- proof of uniformity for that helper is a premise of this theorem.
abbrev Helper (t : Ty) := Tm (.hole :: Dict) t
def useH (e : Helper t) (dev : Bool) (n : Nat) (f : Ops A) (x : A) :=
  eval dev n (push (a := .hole) (dict f) x) e

theorem consumer {f : Ops A} {g : Ops B} {R : A → B → Prop}
    (e : Helper t) (dev : Bool) (n : Nat) (h : Compatible R f g) (p : R x y) :
    Sim .exact (Rel .exact R t) (useH e dev n f x) (useH e dev n g y) :=
  fundamental e dev (.inl rfl) (extend (evidence h) (a := .hole) p)

-- A fully local computation may have dictionaries for its abstract
-- parameter, including handwritten ones, but no producer of that value.
theorem blindBody (body : Tm Dict .bool) (dev : Bool) (n : Nat) (f : Ops A) (g : Ops B) :
    eval dev n (dict f) body = eval dev n (dict g) body :=
  exactEq (fundamental body dev (.inl rfl) (evidence (Observe.emptyRel f g)))

-- Imported functions in the core are proved once, then instantiated at
-- two constructed types. No re-elaboration, inlining or source empty test.
theorem erased (e : Helper .bool) (p : Producer) (dev : Bool) (n : Nat)
    (f : Ops A) (g : Ops B) :
    seqR (produce p dev A n) (useH e dev n (Observe.option f)) =
    seqR (produce p dev B n) (useH e dev n (Observe.option g)) := by
  have pr : Sim .exact (Observe.OptRel (@never A B)) (produce p dev A n) (produce p dev B n) :=
    call (@never A B) p dev (.inl rfl) rfl
  exact exactEq (seqSim pr fun _ _ q =>
    consumer e dev n (Observe.optionLift (Observe.emptyRel f g)) q)

theorem textOfEmpty (e : Helper .text) (dev : Bool) (n : Nat) (f : Ops A) (g : Ops B) :
    useH e dev n (Bridge.vec f) [] = useH e dev n (Bridge.vec g) [] :=
  exactEq (consumer e dev n (Bridge.vecLift (Observe.emptyRel f g)) Bridge.Each.nil)

theorem laterNone (e : Tm (.opt .hole :: Dict) .bool) (dev : Bool) (n : Nat)
    (f : Ops A) (g : Ops B) :
    eval dev n (push (a := .opt .hole) (dict f) none) e =
    eval dev n (push (a := .opt .hole) (dict g) none) e :=
  exactEq (fundamental e dev (.inl rfl)
    (extend (evidence (Observe.emptyRel f g)) (a := .opt .hole) Observe.OptRel.none))

-- Empty helper called twice, strictly, with the full trace each time.
def checkBoth (p : Producer) (dev : Bool) (n : Nat) (f : Ops A) :=
  seqR (produce p dev A n) fun x =>
  seqR (produce p dev A n) fun y => liftOut ((Observe.option f).eq x y)

theorem twoCalls (p : Producer) (dev : Bool) (n : Nat) (f : Ops A) (g : Ops B) :
    checkBoth p dev n f = checkBoth p dev n g := by
  have pr : Sim .exact (Observe.OptRel (@never A B)) (produce p dev A n) (produce p dev B n) :=
    call (@never A B) p dev (.inl rfl) rfl
  exact exactEq (seqSim pr fun _ _ x => seqSim pr fun _ _ y =>
    sameOut _ _ ((Observe.optionLift (Observe.emptyRel f g)).eq x y))

-- A helper over a whole edited product, with arbitrary prefix/suffix
-- comparisons. The completed row order is unchanged.
theorem onSettings (e : Helper .bool) (dev : Bool) (n : Nat)
    (l : Ops L) (r : Ops U) (f : Ops A) (g : Ops B) (x : L × U) :
    useH e dev n (Observe.settings l r f) (Observe.clear x) =
    useH e dev n (Observe.settings l r g) (Observe.clear x) :=
  exactEq (consumer e dev n
    (Observe.joinLift (Observe.identical l)
      (Observe.joinLift (Observe.optionLift (Observe.emptyRel f g)) (Observe.identical r) ", ")
        ", onClick = ") ⟨rfl, Observe.OptRel.none, rfl⟩)

end Param
